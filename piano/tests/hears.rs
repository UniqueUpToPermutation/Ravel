//! Chords made of plain tones, which sound enough like a piano to be told apart.
use ravel_piano::{Listener, RATE};

fn strike(sound: &mut [f32], at: f32, long: f32, pitch: u8) {
    let (rate, hz) = (RATE as f32, 440.0 * 2f32.powf((f32::from(pitch) - 69.0) / 12.0));
    let begin = (at * rate) as usize;
    for (i, out) in sound[begin..].iter_mut().take(((long + 0.1) * rate) as usize).enumerate() {
        let t = i as f32 / rate;
        let tone: f32 = (1..12)
            .map(|h| h as f32)
            .filter(|h| h * hz < 16000.0)
            .map(|h| (std::f32::consts::TAU * h * hz * (1.0 + 0.0003 * h * h).sqrt() * t).sin() / h.powf(1.4) * (-t * (0.8 + 0.5 * h)).exp())
            .sum();
        *out += 0.12 * tone * (t / 0.002).min(1.0) * ((long - t) / 0.06 + 1.0).clamp(0.0, 1.0);
    }
}

#[test]
fn chords() {
    // The last ones are in the second window, so this also tests how windows are joined.
    let played = [(0.5, vec![48, 64, 67]), (1.5, vec![57]), (2.5, vec![53, 60, 69]), (9.0, vec![59, 62, 67])];
    let mut sound = vec![0.0; 12 * RATE];
    for (at, chord) in &played {
        chord.iter().for_each(|p| strike(&mut sound, *at, 0.8, *p));
    }
    let mut listener = Listener::default();
    for piece in sound.chunks(44099) {
        listener.push(piece);
    }
    let heard = listener.finish();
    for (at, chord) in &played {
        let mut found: Vec<u8> = heard.iter().filter(|n| (n.start - at).abs() < 0.05).map(|n| n.pitch).collect();
        found.sort();
        assert_eq!(&found, chord, "at {at}: {heard:?}");
    }
}

#[test]
fn silence() {
    let mut listener = Listener::default();
    listener.push(&vec![0.0; 20 * RATE]);
    assert!(listener.finish().is_empty());
    assert!(Listener::default().finish().is_empty());
}
