//! The real way to storage, against a server on this computer.

use std::io::{Read, Write};
use std::net::TcpListener;
use std::path::Path;
use std::sync::Mutex;
use std::thread;

use synthwaves_core::Error;
use synthwaves_core::storage::{Bucket, Got, Put, Source, Storage};
use url::Url;

/// Takes one whole request, answers it, and gives back its head and body.
fn storage(answer: &'static str) -> (Url, thread::JoinHandle<(String, Vec<u8>)>) {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let url = Url::parse(&format!("http://{}/key?sig=1", listener.local_addr().unwrap())).unwrap();
    let heard = thread::spawn(move || {
        let (mut line, _) = listener.accept().unwrap();
        let (mut all, mut some) = (Vec::new(), [0; 65536]);
        loop {
            let size = line.read(&mut some).unwrap();
            all.extend_from_slice(&some[..size]);
            let Some(end) = all.windows(4).position(|four| four == b"\r\n\r\n") else {
                continue;
            };
            let head = String::from_utf8_lossy(&all[..end]).to_lowercase();
            let length: usize = head
                .lines()
                .find_map(|line| line.strip_prefix("content-length: "))
                .map_or(0, |length| length.parse().unwrap());
            if size == 0 || all.len() >= end + 4 + length {
                line.write_all(answer.as_bytes()).unwrap();
                return (head, all.split_off(end + 4));
            }
        }
    });
    (url, heard)
}

fn put(url: Url, path: &Path) -> Put {
    Put {
        url,
        headers: vec![("Content-MD5".into(), "abc==".into())],
        path: path.to_owned(),
        from: 0,
        size: std::fs::metadata(path).unwrap().len(),
    }
}

#[tokio::test]
async fn a_file_goes_whole_with_its_length_and_nothing_of_ours() {
    let path = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/files/tagged.flac");
    let (url, heard) = storage("HTTP/1.1 200 OK\r\nContent-Length: 0\r\n\r\n");
    let told = Mutex::new(Vec::new());
    Bucket::new()
        .unwrap()
        .put(put(url, &path), &|sent| told.lock().unwrap().push(sent))
        .await
        .unwrap();
    let (head, body) = heard.join().unwrap();
    let bytes = std::fs::read(&path).unwrap();
    assert!(body == bytes, "{} of {} bytes came", body.len(), bytes.len());
    assert!(head.starts_with("put /key?sig=1 "), "{head}");
    assert!(head.contains(&format!("content-length: {}", bytes.len())), "{head}");
    assert!(head.contains("content-md5: abc=="), "{head}");
    for never in ["transfer-encoding", "origin:", "cookie:", "authorization:"] {
        assert!(!head.contains(never), "{never} is in {head}");
    }
    let told = told.into_inner().unwrap();
    assert_eq!(told.last(), Some(&(bytes.len() as u64)));
    assert!(told.is_sorted(), "{told:?}");
}

#[tokio::test]
async fn a_stretch_of_a_file_goes_alone_and_comes_back_with_its_tag() {
    let path = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/files/tagged.flac");
    let (url, heard) = storage("HTTP/1.1 200 OK\r\nETag: \"part-2\"\r\nContent-Length: 0\r\n\r\n");
    let stretch = Put {
        from: 100,
        size: 50,
        ..put(url, &path)
    };
    let tag = Bucket::new().unwrap().put(stretch, &|_| ()).await.unwrap();
    let (_, body) = heard.join().unwrap();
    assert_eq!(body, std::fs::read(&path).unwrap()[100..150]);
    assert_eq!(tag.as_deref(), Some("\"part-2\""));
}

#[tokio::test]
async fn storage_saying_no_is_a_failure() {
    let path = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/files/untagged.mp3");
    let (url, _) = storage("HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\n\r\n");
    let answer = Bucket::new().unwrap().put(put(url, &path), &|_| ()).await;
    assert_eq!(answer, Err(Error::Refused { status: 403 }));
}

#[tokio::test]
async fn nobody_there_is_being_offline() {
    let path = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/files/untagged.mp3");
    let url = Url::parse("http://127.0.0.1:1/key").unwrap();
    let answer = Bucket::new().unwrap().put(put(url, &path), &|_| ()).await;
    assert_eq!(answer, Err(Error::Offline));
}

/// Fetches from a server that gives this answer, into a file of its own.
async fn fetched(answer: &'static str, name: &str) -> (Result<Got, Error>, Option<Vec<u8>>) {
    let (url, _) = storage(answer);
    let to = std::env::temp_dir().join(format!("synthwaves-fetched-{}-{name}", std::process::id()));
    let got = Bucket::new().unwrap().get(url, &to, &|_, _| ()).await;
    let bytes = std::fs::read(&to).ok();
    let _ = std::fs::remove_file(to);
    (got, bytes)
}

#[tokio::test]
async fn a_file_comes_whole_with_its_type() {
    let (got, bytes) = fetched(
        "HTTP/1.1 200 OK\r\nContent-Type: audio/flac\r\nContent-Length: 5\r\n\r\nsound",
        "whole",
    )
    .await;
    let whole = Got {
        size: 5,
        content_type: Some("audio/flac".into()),
    };
    assert_eq!((got, bytes.as_deref()), (Ok(whole), Some(b"sound".as_slice())));
}

#[tokio::test]
async fn a_file_cut_short_is_no_file() {
    let (got, _) = fetched(
        "HTTP/1.1 200 OK\r\nContent-Length: 50\r\nConnection: close\r\n\r\nsound",
        "short",
    )
    .await;
    assert_eq!(got, Err(Error::Offline));
}

#[tokio::test]
async fn a_file_storage_has_not_got_is_not_found() {
    let (got, bytes) = fetched("HTTP/1.1 404 Not Found\r\nContent-Length: 2\r\n\r\nno", "none").await;
    assert_eq!((got, bytes), (Err(Error::NotFound), None));
}
