//! The real network, against a server on this computer.

use std::io::{Read, Write};
use std::net::TcpListener;
use std::thread;

use synthwaves_core::http::{Body, Http, Method, Network, Pass, Request};
use synthwaves_core::{Error, Session, Token};
use url::Url;

/// Answers one request with this, and gives back what it was sent.
fn server(answer: &'static str) -> (Url, thread::JoinHandle<String>) {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let home = Url::parse(&format!("http://{}/session", listener.local_addr().unwrap())).unwrap();
    let heard = thread::spawn(move || {
        let (mut line, _) = listener.accept().unwrap();
        let mut heard = [0; 4096];
        let mut size = line.read(&mut heard).unwrap();
        if heard[..size].ends_with(b"\r\n\r\n") && heard.starts_with(b"POST") {
            size += line.read(&mut heard[size..]).unwrap();
        }
        line.write_all(answer.as_bytes()).unwrap();
        String::from_utf8_lossy(&heard[..size]).to_lowercase()
    });
    (home, heard)
}

fn request(method: Method, url: Url, body: Body) -> Request {
    Request {
        method,
        url,
        pass: Pass::Session(Session::new("42.sig%3D")),
        body,
    }
}

#[tokio::test]
async fn a_redirect_is_the_answer_and_every_cookie_is_heard() {
    let (url, _) = server(
        "HTTP/1.1 303 See Other\r\nLocation: /profile\r\nSet-Cookie: a=; Path=/\r\nSet-Cookie: session_id=9.z; Path=/\r\nContent-Length: 0\r\n\r\n",
    );
    let answer = Network::new()
        .unwrap()
        .send(request(Method::Get, url, Body::Empty))
        .await
        .unwrap();
    assert_eq!((answer.status, answer.header("location")), (303, Some("/profile")));
    assert_eq!(answer.cookie("session_id"), Some("9.z"));
}

#[tokio::test]
async fn a_form_says_where_it_comes_from_and_who_sends_it() {
    let (url, heard) = server("HTTP/1.1 204 No Content\r\n\r\n");
    let origin = url.origin().ascii_serialization();
    let form = Body::Form(vec![
        ("email_address", "a+b@x.com".into()),
        ("password", "p&q=é".into()),
    ]);
    Network::new()
        .unwrap()
        .send(request(Method::Post, url, form))
        .await
        .unwrap();
    let heard = heard.join().unwrap();
    for said in [
        &format!("origin: {origin}\r\n"),
        "cookie: session_id=42.sig%3d\r\n",
        "content-type: application/x-www-form-urlencoded\r\n",
        "email_address=a%2bb%40x.com&password=p%26q%3d%c3%a9",
    ] {
        assert!(heard.contains(said), "{said} is not in {heard}");
    }
}

#[tokio::test]
async fn a_delete_says_where_it_comes_from_too() {
    let (url, heard) = server("HTTP/1.1 204 No Content\r\n\r\n");
    Network::new()
        .unwrap()
        .send(request(Method::Delete, url, Body::Empty))
        .await
        .unwrap();
    assert!(heard.join().unwrap().contains("origin: http://127.0.0.1"));
}

#[tokio::test]
async fn a_token_goes_as_a_bearer_and_never_with_the_session() {
    let (url, heard) = server("HTTP/1.1 204 No Content\r\n\r\n");
    let asked = Request {
        pass: Pass::Token(Token::new("t1")),
        ..request(Method::Put, url, Body::Empty)
    };
    Network::new().unwrap().send(asked).await.unwrap();
    let heard = heard.join().unwrap();
    assert!(heard.contains("authorization: bearer t1\r\n"), "{heard}");
    assert!(!heard.contains("cookie:"), "{heard}");
}

#[tokio::test]
async fn a_file_goes_as_a_part_of_a_form_with_a_name() {
    let (url, heard) = server("HTTP/1.1 204 No Content\r\n\r\n");
    let file = Body::File {
        field: "cover_image",
        bytes: b"picture".to_vec(),
    };
    Network::new()
        .unwrap()
        .send(request(Method::Post, url, file))
        .await
        .unwrap();
    let heard = heard.join().unwrap();
    for said in [
        "content-type: multipart/form-data; boundary=",
        "name=\"cover_image\"; filename=\"cover\"",
        "\r\n\r\npicture\r\n--",
    ] {
        assert!(heard.contains(said), "{said} is not in {heard}");
    }
}

#[tokio::test]
async fn nobody_answering_is_being_offline() {
    let url = Url::parse("http://127.0.0.1:1/").unwrap();
    let answer = Network::new()
        .unwrap()
        .send(request(Method::Get, url, Body::Empty))
        .await;
    assert_eq!(answer.unwrap_err(), Error::Offline);
}
