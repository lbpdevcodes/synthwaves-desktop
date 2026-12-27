mod support;

use serde_json::json;
use support::{World, entry, opened_with};
use synthwaves_core::http::Method;
use synthwaves_core::{Change, Error};

const CREDENTIALS: &str = r#"{"email":"a@b.c","subsonic_password":"s3cret","theme":"x"}"#;

/// What the server answers when the app asks for a token.
fn mints(world: &World, token: &str) {
    world.server.answers(200, &[], CREDENTIALS);
    world
        .server
        .answers(200, &[], &format!(r#"{{"token":"{token}","expires_in":3600}}"#));
}

fn rename() -> Change {
    Change::Put(Some(json!({"playlist": {"name": "Dusk"}})))
}

#[tokio::test]
async fn an_edit_trades_the_session_for_a_token() {
    let world = opened_with(Some("42.sig"));
    mints(&world, "t1");
    world.server.answers(200, &[], r#"{"id":3,"name":"Dusk"}"#);

    let answer = world.app.change(rename(), "/api/v1/playlists/3").await;
    assert_eq!(answer, Ok(json!({"id": 3, "name": "Dusk"})));

    let asked = world.server.asked();
    let said: Vec<_> = asked.iter().map(|one| (one.url.as_str(), one.pass.as_str())).collect();
    assert_eq!(
        said,
        [
            ("https://synthwaves.test/api/v1/native/credentials", "session 42.sig"),
            ("https://synthwaves.test/api/v1/auth/native_token", ""),
            ("https://synthwaves.test/api/v1/playlists/3", "token t1"),
        ]
    );
    assert_eq!(asked[1].body, r#"{"email":"a@b.c","subsonic_password":"s3cret"}"#);
    assert_eq!(
        (asked[2].method, asked[2].body.as_str()),
        (Method::Put, r#"{"playlist":{"name":"Dusk"}}"#)
    );
}

#[tokio::test]
async fn edits_at_once_share_one_token() {
    let world = opened_with(Some("42.sig"));
    mints(&world, "t1");
    world.server.answers(204, &[], "");
    world.server.answers(204, &[], "");
    let delete = |path| world.app.change(Change::Delete, path);
    let (one, two) = tokio::join!(delete("/api/v1/tracks/1"), delete("/api/v1/tracks/2"));
    assert_eq!((one, two), (Ok(json!(null)), Ok(json!(null))));
    assert_eq!(world.server.asked().len(), 4);
}

#[tokio::test]
async fn a_token_that_ran_out_is_renewed_once_and_the_session_stays() {
    let world = opened_with(Some("42.sig"));
    mints(&world, "t1");
    world.server.answers(401, &[], r#"{"error":"Unauthorized"}"#);
    mints(&world, "t2");
    world.server.answers(200, &[], "{}");
    assert_eq!(world.app.change(rename(), "/api/v1/playlists/3").await, Ok(json!({})));
    let asked = world.server.asked();
    assert_eq!((asked[5].pass.as_str(), &asked[5].body), ("token t2", &asked[2].body));

    world.server.answers(401, &[], "");
    mints(&world, "t3");
    world.server.answers(401, &[], "");
    assert_eq!(
        world.app.change(rename(), "/api/v1/playlists/3").await,
        Err(Error::Refused { status: 401 })
    );
    assert_eq!(world.store.kept(), Some(entry("https://synthwaves.test", "42.sig")));
}

#[tokio::test]
async fn edits_refused_at_once_share_the_new_token_too() {
    let world = opened_with(Some("42.sig"));
    mints(&world, "t1");
    world.server.answers(401, &[], "");
    world.server.answers(401, &[], "");
    mints(&world, "t2");
    world.server.answers(204, &[], "");
    world.server.answers(204, &[], "");
    let delete = |path| world.app.change(Change::Delete, path);
    let (one, two) = tokio::join!(delete("/api/v1/tracks/1"), delete("/api/v1/tracks/2"));
    assert_eq!((one, two), (Ok(json!(null)), Ok(json!(null))));
    assert_eq!(world.server.asked().len(), 8);
}

#[tokio::test]
async fn a_session_the_server_forgot_ends_the_sign_in() {
    let world = opened_with(Some("42.sig"));
    world.server.answers(302, &[("location", "/session/new")], "");
    assert_eq!(world.app.read("/api/v1/tracks/1").await, Err(Error::SignedOut));
    assert_eq!(world.store.kept(), None);
}

#[tokio::test]
async fn the_next_person_gets_their_own_token() {
    let world = opened_with(Some("42.sig"));
    mints(&world, "t1");
    world.server.answers(200, &[], "{}");
    world.app.read("/api/v1/tracks/1").await.unwrap();
    world.server.is_synthwaves();
    world.server.answers(303, &[("set-cookie", "session_id=43.sig")], "");
    world.app.sign_in("synthwaves.test", "d@e.f", "pw").await.unwrap();
    mints(&world, "t2");
    world.server.answers(200, &[], "{}");
    world.app.read("/api/v1/tracks/1").await.unwrap();
    assert_eq!(world.server.asked().last().unwrap().pass, "token t2");
}

#[tokio::test]
async fn a_refusal_says_why_in_the_servers_words() {
    let world = opened_with(Some("42.sig"));
    mints(&world, "t1");
    let refusals = [
        (
            r#"{"errors":["Name can't be blank","Too long"]}"#,
            "Name can't be blank. Too long",
        ),
        (
            r#"{"error":"Cannot merge a playlist into itself."}"#,
            "Cannot merge a playlist into itself.",
        ),
    ];
    for (body, why) in refusals {
        world.server.answers(422, &[], body);
        assert_eq!(
            world.app.change(rename(), "/api/v1/playlists/3").await,
            Err(Error::Invalid { why: why.into() })
        );
    }
    world.server.answers(422, &[], "<html>");
    assert_eq!(
        world.app.change(rename(), "/api/v1/playlists/3").await,
        Err(Error::Refused { status: 422 })
    );
}

#[tokio::test]
async fn a_cover_goes_to_its_album_and_again_with_a_new_token() {
    let world = opened_with(Some("42.sig"));
    mints(&world, "t1");
    world.server.answers(401, &[], "");
    mints(&world, "t2");
    world.server.answers(200, &[], r#"{"id":3}"#);
    assert_eq!(world.app.set_cover(3, b"picture".to_vec()).await, Ok(json!({"id": 3})));
    let asked = world.server.asked();
    for (sent, pass) in [(&asked[2], "token t1"), (&asked[5], "token t2")] {
        assert_eq!(
            (sent.method, sent.url.as_str(), sent.pass.as_str(), sent.body.as_str()),
            (
                Method::Put,
                "https://synthwaves.test/api/v1/albums/3/cover",
                pass,
                "cover_image: picture"
            )
        );
    }
}

#[tokio::test]
async fn the_page_reaches_only_what_it_edits() {
    let world = opened_with(Some("42.sig"));
    let elsewhere = [
        "/api/v1/native/credentials",
        "/api/v1/auth/native_token",
        "/api/v1/me",
        "/api/v1/playlists/../me",
        "/api/v1/playlists/%2e%2e/me",
        "/api/v1/playlistsx",
        "/api/import/work",
        "https://evil.test/api/v1/playlists/1",
        "//evil.test/api/v1/playlists/1",
    ];
    for path in elsewhere {
        assert_eq!(world.app.read(path).await, Err(Error::NotTheLibrary), "{path}");
        assert_eq!(
            world.app.change(Change::Delete, path).await,
            Err(Error::NotTheLibrary),
            "{path}"
        );
    }
    assert!(world.server.asked().is_empty());
}
