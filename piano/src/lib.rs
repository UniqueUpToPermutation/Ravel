//! Hears which notes are played on a piano, from sound that comes in a little at a time.
//!
//! The network is Transkun 2.0 by Yujia Yan (MIT, see LICENSE.md). It looks at windows of 16 seconds,
//! each 8 seconds after the last, so notes come out 8 to 16 seconds after they were played.
//! `weights.bin` is made by `scripts/piano-weights.py`. Nothing here touches the disk or the network.

use matrixmultiply::sgemm;
use std::f32::consts::PI;
use std::sync::OnceLock;

/// The sample rate that `Listener::push` takes.
pub const RATE: usize = 44100;

const HOP: usize = 1024;
const WINDOW: usize = 4096;
const SEGMENT: usize = 16 * RATE;
const FRAMES: usize = SEGMENT.div_ceil(HOP) + 1;
const STEP_FRAMES: usize = (8 * RATE).div_ceil(HOP);
const STEP: usize = STEP_FRAMES * HOP;
const AHEAD: usize = 8 * RATE; // silence before the first note, as the network expects
const BANDS: usize = 229;
const KEYS: usize = 90; // two pedals, then the keys of a piano
const D: usize = 256;
const HEADS: usize = 8;
const QUIET: f32 = 0.002; // a window without any louder sample is silence

/// Times are in seconds from the first sample. `sure` is from 0 to 1.
#[derive(Clone, Debug, PartialEq)]
pub struct Note {
    pub start: f32,
    pub end: f32,
    pub pitch: u8,
    pub velocity: u8,
    pub sure: f32,
}

// ---- Weights ----

struct Linear {
    w: Vec<f32>, // rows are outputs
    b: Vec<f32>,
}
struct Norm {
    scale: Vec<f32>,
    shift: Vec<f32>,
}
struct Place {
    proj: Linear,
    a: Linear,
    b: Linear,
}
struct Block {
    attn_scale: Vec<f32>,
    q: Vec<f32>,
    k: Vec<f32>,
    v: Vec<f32>,
    out: Linear,
    wide_scale: Vec<f32>,
    wide: Linear,
    back: Linear,
}
struct Model {
    windows: Vec<Vec<f32>>,
    mel: Vec<(usize, Vec<f32>)>,
    scorer: Linear,
    velocity: [Linear; 2],
    edges: [Linear; 2],
    input_place: Place,
    input: Linear,
    down: [(Linear, Norm); 4],
    up: Linear,
    here: Place,
    asked: Place,
    blocks: Vec<[Block; 2]>, // over pitch, then over time
}

struct Reader(&'static [u8]);
impl Reader {
    fn floats(&mut self, n: usize) -> Vec<f32> {
        let (now, rest) = self.0.split_at(4 * n);
        self.0 = rest;
        now.chunks_exact(4).map(|b| f32::from_le_bytes(b.try_into().unwrap())).collect()
    }
    /// Two bytes for each weight, with a scale for each row. With one byte, notes came up in silence that weren't there.
    fn matrix(&mut self, rows: usize, columns: usize) -> Vec<f32> {
        if rows * columns <= 4000 {
            return self.floats(rows * columns);
        }
        let scale = self.floats(rows);
        let (now, rest) = self.0.split_at(2 * rows * columns);
        self.0 = rest;
        let whole = |b: &[u8]| f32::from(i16::from_le_bytes([b[0], b[1]]));
        now.chunks_exact(2 * columns).zip(scale).flat_map(|(row, s)| row.chunks_exact(2).map(move |b| whole(b) * s)).collect()
    }
    fn linear(&mut self, inputs: usize, outputs: usize) -> Linear {
        Linear { w: self.matrix(outputs, inputs), b: self.floats(outputs) }
    }
    fn norm(&mut self, n: usize) -> Norm {
        Norm { scale: self.floats(n), shift: self.floats(n) }
    }
    fn place(&mut self, coordinates: usize, n: usize) -> Place {
        Place { proj: self.linear(coordinates, n), a: self.linear(n, 4 * n), b: self.linear(4 * n, n) }
    }
    fn block(&mut self) -> Block {
        Block {
            attn_scale: self.floats(D),
            q: self.matrix(D, D),
            k: self.matrix(D, D),
            v: self.matrix(D, D),
            out: self.linear(D, D),
            wide_scale: self.floats(D),
            wide: self.linear(D, 4 * D),
            back: self.linear(4 * D, D),
        }
    }
}

fn model() -> &'static Model {
    static MODEL: OnceLock<Model> = OnceLock::new();
    MODEL.get_or_init(|| {
        let mut r = Reader(include_bytes!("../weights.bin"));
        let sigmoid = |x: f32| 1.0 / (1.0 + (-x).exp());
        let (width, center) = (r.floats(5), r.floats(5));
        let n = WINDOW as f32;
        let mut windows = vec![(0..WINDOW).map(|i| 0.5 - 0.5 * (2.0 * PI * i as f32 / n).cos()).collect::<Vec<_>>()];
        for (w, c) in width.iter().zip(&center) {
            let (w, c) = (sigmoid(*w) * n / 2.0, sigmoid(*c) * n);
            windows.push((0..WINDOW).map(|i| (-0.5 * ((i as f32 - c) / w).powi(2)).exp()).collect());
        }
        let made = Model {
            windows,
            mel: mel(),
            scorer: r.linear(D, 2 * D + 1),
            velocity: [r.linear(3 * D, 512), r.linear(512, 128)],
            edges: [r.linear(3 * D, 512), r.linear(512, 4)],
            input_place: r.place(1, 64),
            input: r.linear(6 * 9, 64),
            down: [(64, 128), (128, 256), (256, 256), (256, 256)].map(|(i, o)| (r.linear(i * 9, o), r.norm(o))),
            up: Linear { w: r.matrix(D, D * 8), b: r.floats(D) },
            here: r.place(2, D),
            asked: r.place(2, D),
            blocks: (0..6).map(|_| [r.block(), r.block()]).collect(),
        };
        assert!(r.0.is_empty());
        made
    })
}

/// Triangles that are evenly spaced in pitch as the ear hears it: where each begins, and its weights.
fn mel() -> Vec<(usize, Vec<f32>)> {
    let to = |hz: f64| 2595.0 * (1.0 + hz / 700.0).log10();
    let (low, high) = (to(30.0), to(8000.0));
    let point = |k: usize| 700.0 * (10f64.powf((low + (high - low) * k as f64 / (BANDS + 1) as f64) / 2595.0) - 1.0);
    let hz = |bin: usize| (RATE / 2) as f64 * bin as f64 / (WINDOW / 2) as f64;
    (0..BANDS)
        .map(|k| {
            let (a, b, c) = (point(k), point(k + 1), point(k + 2));
            let weight = |bin| ((hz(bin) - a) / (b - a)).min((c - hz(bin)) / (c - b)).max(0.0) as f32;
            let bins: Vec<usize> = (0..=WINDOW / 2).filter(|i| weight(*i) > 0.0).collect();
            (bins.first().copied().unwrap_or(0), bins.iter().map(|i| weight(*i)).collect())
        })
        .collect()
}

// ---- Arithmetic ----

/// c = a * b, or c += a * b. Each matrix comes with the steps from row to row and column to column.
fn multiply(m: usize, k: usize, n: usize, a: (&[f32], usize, usize), b: (&[f32], usize, usize), c: (&mut [f32], usize), add: bool) {
    if m == 0 || n == 0 {
        return;
    }
    assert!(a.0.len() > (m - 1) * a.1 + (k - 1) * a.2 && b.0.len() > (k - 1) * b.1 + (n - 1) * b.2 && c.0.len() >= (m - 1) * c.1 + n && c.1 >= n);
    // SAFETY: the sizes were checked just above.
    unsafe {
        sgemm(m, k, n, 1.0, a.0.as_ptr(), a.1 as isize, a.2 as isize, b.0.as_ptr(), b.1 as isize, b.2 as isize, add as u8 as f32, c.0.as_mut_ptr(), c.1 as isize, 1);
    }
}

impl Linear {
    /// Applies to each row of x.
    fn apply(&self, x: &[f32], out: &mut [f32]) {
        let (o, i) = (self.b.len(), self.w.len() / self.b.len());
        let n = x.len() / i;
        out.chunks_exact_mut(o).for_each(|row| row.copy_from_slice(&self.b));
        multiply(n, i, o, (x, i, 1), (&self.w, 1, i), (out, o), true);
    }
    fn of(&self, x: &[f32]) -> Vec<f32> {
        let mut out = vec![0.0; x.len() * self.b.len() / (self.w.len() / self.b.len())];
        self.apply(x, &mut out);
        out
    }
}

/// x * P(a normal variable < x), from a table.
fn gelu(all: &mut [f32]) {
    static TABLE: OnceLock<Vec<f32>> = OnceLock::new();
    const REACH: f32 = 6.0;
    const PER: f32 = 512.0;
    let table = TABLE.get_or_init(|| {
        let (mut sum, step) = (0.0f64, 1.0 / PER as f64);
        let density = |x: f64| (-x * x / 2.0).exp() / (2.0 * std::f64::consts::PI).sqrt();
        (0..=(2.0 * REACH * PER) as usize + 1)
            .map(|i| {
                let x = i as f64 * step - REACH as f64;
                let value = x * sum;
                sum += step / 6.0 * (density(x) + 4.0 * density(x + step / 2.0) + density(x + step));
                value as f32
            })
            .collect()
    });
    for x in all {
        *x = if *x >= REACH {
            *x
        } else if *x <= -REACH {
            0.0
        } else {
            let at = (*x + REACH) * PER;
            let k = at as usize;
            table[k] + (table[k + 1] - table[k]) * (at - k as f32)
        };
    }
}

/// e^x for x up to 0, written so that the compiler can do several at once.
#[inline(always)]
fn exp(x: f32) -> f32 {
    let t = x.max(-87.0) * std::f32::consts::LOG2_E;
    let whole = (t - 0.5) as i32; // rounds to the nearest, as t isn't above 0
    let f = (t - whole as f32) * std::f32::consts::LN_2;
    let p = 1.0 + f * (1.0 + f * (0.5 + f * (1.0 / 6.0 + f * (1.0 / 24.0 + f * (1.0 / 120.0 + f / 720.0)))));
    p * f32::from_bits(((whole + 127) as u32) << 23)
}

/// Each row, so that its squares are 1 on average.
fn level(x: &[f32], out: &mut [f32]) {
    for (x, out) in x.chunks_exact(D).zip(out.chunks_exact_mut(D)) {
        let by = (x.iter().map(|v| v * v).sum::<f32>() / D as f32 + 1e-6).sqrt().recip();
        x.iter().zip(out).for_each(|(x, o)| *o = x * by);
    }
}

impl Place {
    fn of(&self, at: &[f32]) -> Vec<f32> {
        let n = self.proj.b.len();
        let mut x = self.proj.of(at);
        x.iter_mut().for_each(|v| *v = v.cos() / (n as f32 / 2.0).sqrt());
        let mut wide = self.a.of(&x);
        gelu(&mut wide);
        self.b.of(&wide)
    }
}

impl Block {
    /// Changes one row of n places, each D wide. Every place looks at all of "from", then thinks for itself.
    fn run(&self, x: &mut [f32], from: &[f32], room: &mut Vec<f32>) {
        const H: usize = D / HEADS;
        let n = x.len() / D;
        room.resize(10 * n * D + n * n, 0.0);
        let (even, rest) = room.split_at_mut(n * D);
        let (q, rest) = rest.split_at_mut(n * D);
        let (k, rest) = rest.split_at_mut(n * D);
        let (v, rest) = rest.split_at_mut(n * D);
        let (seen, rest) = rest.split_at_mut(n * D);
        let (wide, rest) = rest.split_at_mut(4 * n * D);
        let (out, look) = rest.split_at_mut(n * D);
        let look = &mut look[..n * n];

        level(x, even);
        for (x, w, to) in [(&*even, &self.q, &mut *q), (from, &self.k, &mut *k), (from, &self.v, &mut *v)] {
            multiply(n, D, D, (x, D, 1), (w, 1, D), (to, D), false);
        }
        q.iter_mut().for_each(|v| *v /= (H as f32).sqrt());
        for h in 0..HEADS {
            multiply(n, H, n, (&q[h * H..], D, 1), (&k[h * H..], 1, D), (look, n), false);
            for row in look.chunks_exact_mut(n) {
                let most = row.iter().fold(f32::MIN, |a, b| a.max(*b));
                row.iter_mut().for_each(|v| *v = exp(*v - most));
                let by = row.iter().sum::<f32>().recip();
                row.iter_mut().for_each(|v| *v *= by);
            }
            multiply(n, n, H, (look, n, 1), (&v[h * H..], D, 1), (&mut seen[h * H..], D), false);
        }
        self.out.apply(seen, out);
        add(x, out, &self.attn_scale);

        level(x, even);
        self.wide.apply(even, wide);
        gelu(wide);
        self.back.apply(wide, out);
        add(x, out, &self.wide_scale);
    }
}
fn add(x: &mut [f32], more: &[f32], scale: &[f32]) {
    for (x, more) in x.chunks_exact_mut(D).zip(more.chunks_exact(D)) {
        x.iter_mut().zip(more).zip(scale).for_each(|((x, m), s)| *x += m * s);
    }
}

/// Shares out pieces of some memory among the processor's cores.
fn share<T: Send>(all: &mut [T], piece: usize, work: impl Fn(usize, &mut [T], &mut Vec<f32>) + Sync) {
    // One core is left to whoever is recording.
    let cores = std::thread::available_parallelism().map_or(2, |n| n.get()).saturating_sub(1).clamp(1, 8);
    let next = std::sync::Mutex::new(all.chunks_mut(piece).enumerate());
    std::thread::scope(|scope| {
        for _ in 0..cores {
            scope.spawn(|| {
                let mut room = Vec::new();
                loop {
                    let Some((k, part)) = next.lock().unwrap().next() else { break };
                    work(k, part, &mut room);
                }
            });
        }
    });
}

/// An image with several channels, as [row][channel][column]. Rows are moments and columns pitches.
struct Image {
    rows: usize,
    channels: usize,
    columns: usize,
    data: Vec<f32>,
}
impl Image {
    /// A 3 by 3 filter with a border of zeros, taking each "down"th row and "along"th column.
    fn filter(&self, by: &Linear, down: usize, along: usize) -> Image {
        let (rows, columns, channels) = ((self.rows - 1) / down + 1, (self.columns - 1) / along + 1, by.b.len());
        let mut data = vec![0.0; rows * columns * channels];
        share(&mut data, columns * channels, |r, out, room| {
            room.clear();
            room.resize(self.channels * 9 * columns, 0.0);
            for c in 0..self.channels {
                for y in 0..3 {
                    let Some(row) = (r * down + y).checked_sub(1).filter(|row| *row < self.rows) else { continue };
                    let from = &self.data[(row * self.channels + c) * self.columns..][..self.columns];
                    for x in 0..3 {
                        let to = &mut room[(c * 9 + y * 3 + x) * columns..][..columns];
                        for (k, v) in to.iter_mut().enumerate() {
                            if let Some(s) = (k * along + x).checked_sub(1).and_then(|at| from.get(at)) {
                                *v = *s;
                            }
                        }
                    }
                }
            }
            out.chunks_exact_mut(columns).zip(&by.b).for_each(|(row, b)| row.fill(*b));
            multiply(channels, self.channels * 9, columns, (&by.w, self.channels * 9, 1), (room, columns, 1), (out, columns), true);
        });
        Image { rows, channels, columns, data }
    }
    /// Evens out each quarter of the channels over the whole image.
    fn normalize(&mut self, by: &Norm) {
        let (group, line) = (self.channels / 4, self.columns);
        for g in 0..4 {
            let own = |data: &[f32], f: &mut dyn FnMut(f32)| data.chunks_exact(self.channels * line).for_each(|row| row[g * group * line..][..group * line].iter().for_each(|v| f(*v)));
            let (mut sum, mut squares, n) = (0.0f64, 0.0f64, (self.rows * group * line) as f64);
            own(&self.data, &mut |v| sum += v as f64);
            own(&self.data, &mut |v| squares += (v as f64 - sum / n).powi(2));
            let (mean, by_all) = ((sum / n) as f32, ((squares / n + 1e-5).sqrt().recip()) as f32);
            for row in self.data.chunks_exact_mut(self.channels * line) {
                for c in g * group..(g + 1) * group {
                    row[c * line..][..line].iter_mut().for_each(|v| *v = (*v - mean) * by_all * by.scale[c] + by.shift[c]);
                }
            }
        }
    }
}

/// The power at each frequency of two windows of sound at once.
fn spectra(re: &mut [f32], im: &mut [f32], power: &mut [Vec<f32>; 2]) {
    static TURNS: OnceLock<Vec<(f32, f32)>> = OnceLock::new();
    let turns = TURNS.get_or_init(|| (0..WINDOW / 2).map(|i| (-2.0 * std::f64::consts::PI * i as f64 / WINDOW as f64).sin_cos()).map(|(s, c)| (c as f32, s as f32)).collect());
    let bits = WINDOW.trailing_zeros();
    for i in 0..WINDOW {
        let j = i.reverse_bits() >> (usize::BITS - bits);
        if i < j {
            re.swap(i, j);
            im.swap(i, j);
        }
    }
    let mut half = 1;
    while half < WINDOW {
        for from in (0..WINDOW).step_by(2 * half) {
            for k in 0..half {
                let ((c, s), a, b) = (turns[k * (WINDOW / 2 / half)], from + k, from + k + half);
                let (x, y) = (re[b] * c - im[b] * s, re[b] * s + im[b] * c);
                (re[b], im[b]) = (re[a] - x, im[a] - y);
                re[a] += x;
                im[a] += y;
            }
        }
        half *= 2;
    }
    for k in 0..=WINDOW / 2 {
        let m = (WINDOW - k) % WINDOW;
        let (a, b, c, d) = (re[k] + re[m], im[k] - im[m], im[k] + im[m], re[m] - re[k]);
        power[0][k] = (a * a + b * b) / 4.0 / WINDOW as f32;
        power[1][k] = (c * c + d * d) / 4.0 / WINDOW as f32;
    }
}

// ---- The network ----

/// What the network makes of each key at each moment, D numbers for every key and frame.
fn look(sound: &[f32]) -> Vec<f32> {
    let m = model();
    let sample = |at: usize| at.checked_sub(WINDOW / 2).and_then(|k| sound.get(k)).copied().unwrap_or(0.0);

    // Loudness doesn't matter: the average is taken over all windows, most of which overlap.
    let (mut sum, mut squares, n) = (0.0f64, 0.0f64, (FRAMES * WINDOW) as f64);
    for f in 0..FRAMES {
        (0..WINDOW).for_each(|i| sum += sample(f * HOP + i) as f64);
    }
    let mean = sum / n;
    for f in 0..FRAMES {
        (0..WINDOW).for_each(|i| squares += (sample(f * HOP + i) as f64 - mean).powi(2));
    }
    let (mean, by) = (mean as f32, 1.0 / ((squares / (n - 1.0)).sqrt() as f32 + 1e-8));

    let mut x = Image { rows: FRAMES, channels: 6, columns: BANDS, data: vec![0.0; FRAMES * 6 * BANDS] };
    share(&mut x.data, 6 * BANDS, |f, out, _| {
        let frame: Vec<f32> = (0..WINDOW).map(|i| (sample(f * HOP + i) - mean) * by).collect();
        let mut power = [vec![0.0; WINDOW / 2 + 1], vec![0.0; WINDOW / 2 + 1]];
        for (pair, out) in m.windows.chunks_exact(2).zip(out.chunks_exact_mut(2 * BANDS)) {
            let [mut re, mut im] = [0, 1].map(|k| frame.iter().zip(&pair[k]).map(|(x, w)| x * w).collect::<Vec<f32>>());
            spectra(&mut re, &mut im, &mut power);
            for (power, out) in power.iter().zip(out.chunks_exact_mut(BANDS)) {
                for ((from, weights), out) in m.mel.iter().zip(out) {
                    let sum: f32 = power[*from..].iter().zip(weights).map(|(p, w)| p * w).sum();
                    *out = ((sum + 1e-5).ln() - 1e-5f32.ln()) / -1e-5f32.ln();
                }
            }
        }
    });

    let mut x = x.filter(&m.input, 1, 1);
    let places = m.input_place.of(&(0..BANDS).map(|k| k as f32).collect::<Vec<_>>());
    let mut wider = Image { rows: FRAMES + 7, channels: 64, columns: BANDS + 3, data: vec![0.0; (FRAMES + 7) * 64 * (BANDS + 3)] };
    for (k, line) in x.data.chunks_exact_mut(BANDS).enumerate() {
        let (row, c) = (k / 64, k % 64);
        line.iter_mut().enumerate().for_each(|(b, v)| *v += places[b * 64 + c]);
        wider.data[((row + 4) * 64 + c) * (BANDS + 3) + 2..][..BANDS].copy_from_slice(line);
    }
    x = wider;
    for (k, ((filter, norm), (down, along))) in m.down.iter().zip([(2, 1), (2, 2), (2, 2), (1, 1)]).enumerate() {
        x = x.filter(filter, down, along);
        x.normalize(norm);
        if k < 3 {
            share(&mut x.data, 1 << 16, |_, part, _| gelu(part));
        }
    }

    // Each moment has a place for the whole, then the pitches that sound, then the keys that are asked about.
    let (times, sounding) = (x.rows + 1, x.columns + 1);
    let across = sounding + KEYS;
    let grid = |columns: &[f32]| (0..times).flat_map(|t| columns.iter().flat_map(move |c| [t as f32, *c])).collect::<Vec<f32>>();
    let here = m.here.of(&grid(&(0..sounding).map(|k| k as f32).collect::<Vec<_>>()));
    let keys: Vec<f32> = [-64.0, -67.0].into_iter().chain((21..=108).map(|k| k as f32)).collect();
    let asked = m.asked.of(&grid(&keys));
    let mut all = vec![0.0; times * across * D];
    for (t, row) in all.chunks_exact_mut(across * D).enumerate() {
        row[..sounding * D].copy_from_slice(&here[t * sounding * D..][..sounding * D]);
        row[sounding * D..].copy_from_slice(&asked[t * KEYS * D..][..KEYS * D]);
        if t > 0 {
            for c in 0..D {
                let line = &x.data[((t - 1) * D + c) * x.columns..][..x.columns];
                line.iter().enumerate().for_each(|(k, v)| row[(k + 1) * D + c] += v);
            }
        }
    }
    let (mut turned, mut before) = (vec![0.0; all.len()], vec![0.0; all.len()]);
    for [over_pitch, over_time] in &m.blocks {
        // Both look at how it was before this step.
        turn(&all, &mut before, times, across);
        share(&mut all, across * D, |_, row, room| {
            let from = row.to_vec();
            over_pitch.run(row, &from, room);
        });
        turn(&all, &mut turned, times, across);
        share(&mut turned, times * D, |k, row, room| over_time.run(row, &before[k * times * D..][..times * D], room));
        turn(&turned, &mut all, across, times);
    }
    turn(&all, &mut turned, times, across);

    // Back to single frames.
    let mut out = vec![0.0; KEYS * FRAMES * D];
    share(&mut out, FRAMES * D, |key, out, room| {
        let from = &turned[((sounding + key) * times + 1) * D..][..(times - 1) * D];
        room.resize(D, 0.0);
        for part in 0..8 {
            let n = (FRAMES - part).div_ceil(8).min(times - 1);
            out.chunks_exact_mut(D).skip(part).step_by(8).for_each(|row| row.copy_from_slice(&m.up.b));
            multiply(n, D, D, (from, D, 1), (&m.up.w[part..], D * 8, 8), (&mut out[part * D..], 8 * D), true);
        }
    });
    out
}

/// Swaps rows and columns of a table whose cells are D wide.
fn turn(from: &[f32], to: &mut [f32], rows: usize, columns: usize) {
    share(to, rows * D, |c, out, _| {
        for r in 0..rows {
            out[r * D..][..D].copy_from_slice(&from[(r * columns + c) * D..][..D]);
        }
    });
}

/// One key from a window: where its notes begin and end, in frames, and how much better that is than no note.
fn spans(key: &[f32], from: usize) -> Vec<(usize, usize, f32)> {
    let m = model();
    let sides = m.scorer.of(key);
    let wide = 2 * D + 1;
    let diagonal: Vec<f32> = (0..FRAMES).map(|t| sides[t * wide + 2 * D]).collect();
    let mut score = vec![0.0; FRAMES * FRAMES]; // [begin][end]
    multiply(FRAMES, D, FRAMES, (&sides[D..], wide, 1), (&sides, 1, wide), (&mut score, FRAMES), false);
    let value = |begin: usize, end: usize| score[begin * FRAMES + end] * (end - begin) as f32 / (D as f32).sqrt();
    let mut best = vec![0.0f32; FRAMES];
    let mut next = vec![0; FRAMES]; // where the note that begins here ends, or 0
    best[FRAMES - 1] = diagonal[FRAMES - 1].max(0.0);
    for t in (0..FRAMES - 1).rev() {
        let mut most = best[t + 1];
        for end in t + 1..FRAMES {
            let v = best[end] + value(t, end);
            if v > most {
                most = v;
                next[t] = end;
            }
        }
        best[t] = most + diagonal[t].max(0.0);
    }
    let (mut out, mut t) = (Vec::new(), from);
    while t < FRAMES - 1 {
        if diagonal[t] > 0.0 {
            out.push((t, t, diagonal[t]));
        }
        if next[t] > 0 {
            out.push((t, next[t], value(t, next[t])));
            t = next[t];
        } else {
            t += 1;
        }
    }
    if t == FRAMES - 1 && diagonal[t] > 0.0 {
        out.push((t, t, diagonal[t]));
    }
    out
}

// ---- A whole take ----

struct Event {
    note: Note,
    begins: bool, // or else it was already sounding when the window began
    ends: bool,
}

/// Takes the sound of one recording, of any length.
pub struct Listener {
    sound: Vec<f32>, // from the beginning of the next window
    window: usize,
    from: [usize; KEYS],
    events: Vec<Vec<Event>>,
    given: usize,
}

impl Default for Listener {
    fn default() -> Self {
        Listener { sound: vec![0.0; AHEAD], window: 0, from: [AHEAD / HOP; KEYS], events: (0..KEYS).map(|_| Vec::new()).collect(), given: 0 }
    }
}

impl Listener {
    /// Adds sound at 44.1 kHz. True if there was enough to hear more notes, which takes a moment.
    pub fn push(&mut self, sound: &[f32]) -> bool {
        self.sound.extend_from_slice(sound);
        self.given += sound.len();
        let before = self.window;
        while self.sound.len() >= SEGMENT {
            self.hear();
        }
        self.window > before
    }

    /// Hears the rest, and returns all notes in order of time.
    pub fn finish(mut self) -> Vec<Note> {
        let end = self.sound.len() + AHEAD;
        self.sound.resize(end, 0.0);
        while !self.sound.is_empty() {
            self.hear();
        }
        let end = self.given as f32 / RATE as f32;
        for last in self.events.iter_mut().filter_map(|e| e.last_mut()) {
            last.ends = true;
        }
        self.notes().into_iter().filter(|n| n.start < end).map(|n| Note { end: n.end.min(end), ..n }).collect()
    }

    /// The notes so far. The last ones may still change.
    pub fn notes(&self) -> Vec<Note> {
        let mut out = Vec::new();
        for events in &self.events[2..] {
            let own: Vec<&Event> = events.iter().filter(|e| e.ends).collect();
            for (k, e) in own.iter().enumerate() {
                let end = own.get(k + 1).map_or(e.note.end, |n| e.note.end.min(n.note.start));
                if end > e.note.start {
                    out.push(Note { end, ..e.note.clone() });
                }
            }
        }
        out.sort_by(|a, b| a.start.total_cmp(&b.start).then(a.pitch.cmp(&b.pitch)));
        out
    }

    fn hear(&mut self) {
        let begin = (self.window * STEP) as f32 / RATE as f32 - 8.0;
        let now = &self.sound[..self.sound.len().min(SEGMENT)];
        if now.iter().any(|v| v.abs() > QUIET) {
            let heard = look(now);
            let mut keys: Vec<Vec<(Event, usize)>> = (0..KEYS).map(|_| Vec::new()).collect();
            share(&mut keys, 1, |k, out, _| out[0] = key(&heard[k * FRAMES * D..][..FRAMES * D], self.from[k], k));
            for (k, found) in keys.into_iter().enumerate() {
                self.from[k] = 0;
                for (mut e, last) in found {
                    if e.ends {
                        self.from[k] = last.saturating_sub(STEP_FRAMES); // what came before is settled
                    }
                    e.note.start = (e.note.start + begin).max(0.0);
                    e.note.end = (e.note.end + begin).max(e.note.start);
                    self.take(k, e);
                }
            }
        } else {
            self.from = [0; KEYS];
        }
        self.window += 1;
        self.sound.drain(..STEP.min(self.sound.len()));
    }

    /// Joins what two windows say about the same note.
    fn take(&mut self, k: usize, e: Event) {
        if let Some(last) = self.events[k].last_mut().filter(|last| e.note.start < last.note.end) {
            if e.begins {
                *last = e;
            } else {
                last.ends = e.ends;
                last.note.end = last.note.end.max(e.note.end);
            }
        } else if e.begins {
            self.events[k].push(e);
        }
    }
}

/// The notes of one key in a window, in seconds from its beginning, each with its last frame.
fn key(seen: &[f32], from: usize, k: usize) -> Vec<(Event, usize)> {
    let m = model();
    let found = spans(seen, from);
    let mut sides = Vec::with_capacity(found.len() * 3 * D);
    for (a, b, _) in &found {
        let (a, b) = (&seen[a * D..][..D], &seen[b * D..][..D]);
        sides.extend_from_slice(a);
        sides.extend_from_slice(b);
        sides.extend(a.iter().zip(b).map(|(a, b)| a * b));
    }
    let ask = |[one, two]: &[Linear; 2]| {
        let mut x = one.of(&sides);
        gelu(&mut x);
        two.of(&x)
    };
    let (loud, edges) = (ask(&m.velocity), ask(&m.edges));
    // Where between two frames an edge lies.
    let shift = |x: f32| {
        let mean = if x.abs() < 0.01 { 0.5 + x / 12.0 } else { 1.0 / (1.0 - (-x).exp()) - 1.0 / x };
        ((mean - 0.5) / 0.99).clamp(-0.5, 0.5)
    };
    let (seconds, last_frame) = (HOP as f32 / RATE as f32, (SEGMENT as f32 / HOP as f32).round() as usize);
    let mut end_before = 0.0f32;
    found
        .iter()
        .zip(loud.chunks_exact(128).zip(edges.chunks_exact(4)))
        .map(|((a, b, better), (loud, edge))| {
            let start = ((*a as f32 + shift(edge[0])) * seconds).max(end_before);
            let end = ((*b as f32 + shift(edge[1])) * seconds).max(start + 1e-6);
            end_before = end;
            let velocity = (0..128).max_by(|a, b| loud[*a].total_cmp(&loud[*b])).unwrap() as u8;
            let note = Note { start, end, pitch: (k + 19) as u8, velocity, sure: 1.0 - (-better / 10.0).exp() };
            (Event { note, begins: *a > 0 || edge[2] > 0.0, ends: *b < last_frame || edge[3] > 0.0 }, *b)
        })
        .collect()
}
