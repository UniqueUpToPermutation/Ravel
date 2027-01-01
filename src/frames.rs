//! Messages from the panel script: JSON between markers, mixed in with
//! whatever else Instrument X prints.

const START: &[u8] = b"@@IXS";
const END: &[u8] = b"IXS@@";

fn find(haystack: &[u8], needle: &[u8]) -> Option<usize> {
    haystack.windows(needle.len()).position(|w| w == needle)
}

/// Removes complete messages from the buffer and returns their JSON.
pub fn drain(buffer: &mut Vec<u8>) -> Vec<String> {
    let mut found = Vec::new();
    loop {
        let Some(start) = find(buffer, START) else {
            // Keep a tail in case a marker is split across reads.
            let extra = buffer.len().saturating_sub(START.len() - 1);
            buffer.drain(..extra);
            return found;
        };
        buffer.drain(..start);
        let Some(end) = find(&buffer[START.len()..], END) else {
            return found;
        };
        let body = &buffer[START.len()..START.len() + end];
        found.push(String::from_utf8_lossy(body).into_owned());
        buffer.drain(..START.len() + end + END.len());
    }
}

/// The name a message is remembered under, so only the latest is kept.
pub fn key(message: &serde_json::Value) -> Option<String> {
    let kind = message.get("t")?.as_str()?;
    Some(match message.get("i") {
        Some(i) => format!("{kind}{i}"),
        None => kind.to_string(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_messages_among_noise_and_across_reads() {
        let input = b"log line\n@@IXS{\"t\":\"a\"}IXS@@\nnoise @@IXS{\"t\":\"b\"}IXS@@";
        for split in 0..input.len() {
            let mut buffer = input[..split].to_vec();
            let mut all = drain(&mut buffer);
            buffer.extend_from_slice(&input[split..]);
            all.extend(drain(&mut buffer));
            assert_eq!(all, ["{\"t\":\"a\"}", "{\"t\":\"b\"}"], "split at {split}");
        }
    }

    #[test]
    fn noise_does_not_pile_up() {
        let mut buffer = vec![b'x'; 100_000];
        assert!(drain(&mut buffer).is_empty());
        assert!(buffer.len() < 8);
    }
}
