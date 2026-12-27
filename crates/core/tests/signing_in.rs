mod support;

use support::{Asked, entry, opened_with, opened_with_entry};

use synthwaves_core::http::Method;
use synthwaves_core::{Change, Error};

#[tokio::test]
async fn signing_in_keeps_the_session_the_server_gives() {
    let world = opened_with(None);
    world.server.is_synthwaves();
    let cookie = "session_id=42.sig%3D; Max-Age=34560000; Path=/; HttpOnly; Secure; SameSite=Lax";
    world
        .server
        .answers(303, &[("set-cookie", "return_to=; Path=/"), ("set-cookie", cookie)], "");

    let home = world.app.sign_in("synthwaves.test", "ann@example.com", "neon").await;

    assert_eq!(home, "https://synthwaves.test".parse());
    assert_eq!(world.store.kept(), Some(entry("https://synthwaves.test", "42.sig%3D")));
    assert_eq!(world.app.signed_in(), Ok(home.ok()));
    let sent = Asked {
        method: Method::Post,
        url: "https://synthwaves.test/session".into(),
        pass: String::new(),
        body: "email_address=ann@example.com&password=neon".into(),
    };
    assert_eq!(world.server.asked()[1..], [sent]);
}

#[tokio::test]
async fn a_refused_password_is_said_to_be_one_and_keeps_nothing() {
    let world = opened_with(None);
    world.server.is_synthwaves();
    world
        .server
        .answers(422, &[], "<html>Try another email address or password.</html>");

    let refused = world.app.sign_in("synthwaves.test", "ann@example.com", "wrong").await;

    assert_eq!(refused, Err(Error::WrongPassword));
    assert_eq!(world.store.kept(), None);
}

#[tokio::test]
async fn too_many_tries_are_not_called_a_wrong_password() {
    let world = opened_with(None);
    world.server.is_synthwaves();
    world.server.answers(429, &[], "");
    assert_eq!(
        world.app.sign_in("synthwaves.test", "ann@example.com", "neon").await,
        Err(Error::TooManyTries)
    );
}

#[tokio::test]
async fn no_connection_is_not_called_a_wrong_password() {
    let world = opened_with(None);
    world.server.is_unreachable();
    assert_eq!(
        world.app.sign_in("synthwaves.test", "ann@example.com", "neon").await,
        Err(Error::Offline)
    );
}

#[tokio::test]
async fn a_server_in_trouble_says_with_what() {
    let world = opened_with(None);
    world.server.answers(503, &[], "");
    assert_eq!(
        world.app.sign_in("synthwaves.test", "ann@example.com", "neon").await,
        Err(Error::Refused { status: 503 })
    );
}

#[tokio::test]
async fn signing_out_ends_the_session_there_and_here() {
    let world = opened_with(Some("42.sig"));
    world.server.answers(303, &[], "");
    world.app.sign_out().await.unwrap();
    let asked = &world.server.asked()[0];
    assert_eq!(
        (asked.method, asked.url.as_str()),
        (Method::Delete, "https://synthwaves.test/session")
    );
    assert_eq!(asked.pass, "session 42.sig");
    assert_eq!((world.store.kept(), world.app.signed_in()), (None, Ok(None)));
}

#[tokio::test]
async fn signing_out_with_no_connection_still_signs_out_here_and_says_so() {
    let world = opened_with(Some("42.sig"));
    world.server.is_unreachable();
    assert_eq!(world.app.sign_out().await, Err(Error::Offline));
    assert_eq!((world.store.kept(), world.app.signed_in()), (None, Ok(None)));
}

#[tokio::test]
async fn a_password_goes_only_to_a_synthwaves_server() {
    let another = r#"{"subsonic-response":{"status":"failed","type":"navidrome"}}"#;
    let moved = [("location", "https://www.synthwaves.test/rest/ping.view")];
    for (status, headers, body) in [
        (200, &[][..], "<html>A shop</html>"),
        (200, &[], another),
        (404, &[], ""),
        (301, &moved, r#"{"subsonic-response":{"type":"synthwaves.fm"}}"#),
    ] {
        let world = opened_with(None);
        world.server.answers(status, headers, body);

        let refused = world.app.sign_in("synthwaves.test", "ann@example.com", "neon").await;

        assert_eq!(refused, Err(Error::NotAServer), "{status} {body}");
        let asked = world.server.asked();
        assert_eq!(asked.len(), 1);
        assert_eq!(asked[0].url, "https://synthwaves.test/rest/ping.view?f=json");
        assert_eq!((asked[0].pass.as_str(), asked[0].body.as_str()), ("", ""));
    }
}

#[tokio::test]
async fn an_address_that_is_none_is_never_asked() {
    let world = opened_with(None);
    let refused = world
        .app
        .sign_in("http://synthwaves.test", "ann@example.com", "neon")
        .await;
    assert_eq!(refused, Err(Error::NotAnAddress));
    assert!(world.server.asked().is_empty());
}

#[tokio::test]
async fn a_sign_in_from_before_servers_were_named_is_to_synthwaves_fm() {
    let world = opened_with_entry(Some("42.sig%3D".into()));
    assert_eq!(world.app.signed_in(), Ok("synthwaves.fm".parse().ok()));

    world.server.answers(200, &[], "{}");
    world.app.read("/web/home").await.unwrap();

    let asked = &world.server.asked()[0];
    assert_eq!(asked.url, "https://synthwaves.fm/web/home");
    assert_eq!(asked.pass, "session 42.sig%3D");
}

#[tokio::test]
async fn an_entry_that_names_no_usable_server_signs_nobody_in() {
    for entry in [
        r#"{"server":"http://evil.test","session":"42.sig"}"#,
        r#"{"session":"42.sig"}"#,
        "{",
    ] {
        let world = opened_with_entry(Some(entry.into()));
        assert_eq!(world.app.signed_in(), Ok(None), "{entry}");
        assert_eq!(world.app.read("/web/home").await, Err(Error::SignedOut), "{entry}");
        assert!(world.server.asked().is_empty());
    }
}

#[tokio::test]
async fn moving_to_another_server_takes_neither_session_nor_token_along() {
    let world = opened_with(Some("1.old"));
    let mints = |token: &str| {
        let known = r#"{"email":"a@b.c","subsonic_password":"s3cret"}"#;
        world.server.answers(200, &[], known);
        world.server.answers(200, &[], &format!(r#"{{"token":"{token}"}}"#));
        world.server.answers(204, &[], "");
    };
    mints("t-old");
    world.app.change(Change::Delete, "/api/v1/tracks/1").await.unwrap();
    world.server.answers(303, &[], "");
    world.app.sign_out().await.unwrap();
    let before = world.server.asked().len();

    world.server.is_synthwaves();
    // Two servers can count their sessions alike.
    world.server.answers(303, &[("set-cookie", "session_id=1.old")], "");
    world
        .app
        .sign_in("other.test", "ann@example.com", "neon")
        .await
        .unwrap();
    mints("t-new");
    world.app.change(Change::Delete, "/api/v1/tracks/1").await.unwrap();

    let asked = &world.server.asked()[before..];
    assert!(asked.iter().all(|one| one.url.starts_with("https://other.test/")));
    assert_eq!(asked.last().unwrap().pass, "token t-new");
}
