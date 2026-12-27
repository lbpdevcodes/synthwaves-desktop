mod support;

use support::{Asked, opened_with};
use synthwaves_core::Error;
use synthwaves_core::http::Method;

#[tokio::test]
async fn signing_in_keeps_the_session_the_server_gives() {
    let world = opened_with(None);
    let cookie = "session_id=42.sig%3D; Max-Age=34560000; Path=/; HttpOnly; Secure; SameSite=Lax";
    world
        .server
        .answers(303, &[("set-cookie", "return_to=; Path=/"), ("set-cookie", cookie)], "");

    world.app.sign_in("ann@example.com", "neon").await.unwrap();

    assert_eq!(world.store.kept().as_deref(), Some("42.sig%3D"));
    let sent = Asked {
        method: Method::Post,
        url: "https://synthwaves.test/session".into(),
        pass: String::new(),
        body: "email_address=ann@example.com&password=neon".into(),
    };
    assert_eq!(world.server.asked(), [sent]);
}

#[tokio::test]
async fn a_refused_password_is_said_to_be_one_and_keeps_nothing() {
    let world = opened_with(None);
    world
        .server
        .answers(422, &[], "<html>Try another email address or password.</html>");

    let refused = world.app.sign_in("ann@example.com", "wrong").await;

    assert_eq!(refused, Err(Error::WrongPassword));
    assert_eq!(world.store.kept(), None);
}

#[tokio::test]
async fn too_many_tries_are_not_called_a_wrong_password() {
    let world = opened_with(None);
    world.server.answers(429, &[], "");
    assert_eq!(
        world.app.sign_in("ann@example.com", "neon").await,
        Err(Error::TooManyTries)
    );
}

#[tokio::test]
async fn no_connection_is_not_called_a_wrong_password() {
    let world = opened_with(None);
    world.server.is_unreachable();
    assert_eq!(world.app.sign_in("ann@example.com", "neon").await, Err(Error::Offline));
}

#[tokio::test]
async fn a_server_in_trouble_says_with_what() {
    let world = opened_with(None);
    world.server.answers(503, &[], "");
    assert_eq!(
        world.app.sign_in("ann@example.com", "neon").await,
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
    assert_eq!((world.store.kept(), world.app.signed_in()), (None, Ok(false)));
}

#[tokio::test]
async fn signing_out_with_no_connection_still_signs_out_here_and_says_so() {
    let world = opened_with(Some("42.sig"));
    world.server.is_unreachable();
    assert_eq!(world.app.sign_out().await, Err(Error::Offline));
    assert_eq!((world.store.kept(), world.app.signed_in()), (None, Ok(false)));
}
