mod support;

use serde_json::json;
use support::{entry, opened_with};
use synthwaves_core::http::Method;
use synthwaves_core::{Change, Error, Media};

const STORAGE: &str = "https://bucket.91ca54d7850d252a697743ed85f8491b.r2.cloudflarestorage.com/k3y?X-Amz-Signature=s";

#[tokio::test]
async fn the_library_is_read_as_the_person_kept_from_last_time() {
    let world = opened_with(Some("42.sig"));
    world.server.answers(200, &[], r#"{"playlists":[]}"#);

    assert_eq!(world.app.read("/web/playlists").await, Ok(json!({"playlists": []})));

    let asked = &world.server.asked()[0];
    assert_eq!((asked.method, asked.pass.as_str()), (Method::Get, "session 42.sig"));
    assert_eq!(asked.url, "https://synthwaves.test/web/playlists");
}

#[tokio::test]
async fn a_search_keeps_its_words() {
    let world = opened_with(Some("42.sig"));
    world.server.answers(200, &[], "{}");
    world.app.read("/web/search?q=daft%20punk").await.unwrap();
    assert_eq!(
        world.server.asked()[0].url,
        "https://synthwaves.test/web/search?q=daft%20punk"
    );
}

#[tokio::test]
async fn the_session_goes_nowhere_but_the_library() {
    let world = opened_with(Some("42.sig"));
    let elsewhere = [
        "https://evil.test/web/home",
        "//evil.test/web/home",
        "/web/../profile",
        "/web/%2e%2e/profile",
        "/web/../api/v1/me",
        "/profile",
        "web/home",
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

#[tokio::test]
async fn a_change_is_sent_with_what_it_says() {
    let world = opened_with(Some("42.sig"));
    world.server.answers(204, &[], "");
    world
        .app
        .change(Change::Put(Some(json!({"position": 61}))), "/web/videos/7/position")
        .await
        .unwrap();
    let asked = &world.server.asked()[0];
    assert_eq!((asked.method, asked.body.as_str()), (Method::Put, r#"{"position":61}"#));
}

#[tokio::test]
async fn what_is_not_there_is_not_found() {
    let world = opened_with(Some("42.sig"));
    world.server.answers(404, &[], r#"{"error":"Not found"}"#);
    assert_eq!(world.app.read("/web/albums/9").await, Err(Error::NotFound));
}

#[tokio::test]
async fn an_answer_that_is_not_json_is_unreadable() {
    let world = opened_with(Some("42.sig"));
    world.server.answers(200, &[], "<html>");
    assert_eq!(world.app.read("/web/home").await, Err(Error::Unreadable));
}

#[tokio::test]
async fn nobody_signed_in_asks_the_server_nothing() {
    let world = opened_with(None);
    assert_eq!(world.app.read("/web/home").await, Err(Error::SignedOut));
    assert!(world.server.asked().is_empty());
}

#[tokio::test]
async fn a_session_the_server_no_longer_knows_is_forgotten() {
    let world = opened_with(Some("42.sig"));
    assert_eq!(world.app.signed_in(), Ok("synthwaves.test".parse().ok()));
    world.server.answers(401, &[], "");
    assert_eq!(world.app.read("/web/home").await, Err(Error::SignedOut));
    assert_eq!(world.app.signed_in(), Ok(None));
    assert_eq!(world.store.kept(), None);
}

#[tokio::test]
async fn a_password_store_is_asked_once() {
    let world = opened_with(Some("42.sig"));
    assert_eq!(world.app.signed_in(), Ok("synthwaves.test".parse().ok()));
    *world.store.0.lock().unwrap() = Some(entry("https://synthwaves.test", "another"));
    world.server.answers(200, &[], "{}");
    world.app.read("/web/home").await.unwrap();
    assert_eq!(world.server.asked()[0].pass, "session 42.sig");
}

#[tokio::test]
async fn a_song_and_a_video_stream_from_where_the_server_sends_them() {
    let world = opened_with(Some("42.sig"));
    for (media, path) in [
        (Media::Song(5), "/web/tracks/5/audio"),
        (Media::Video(7), "/web/videos/7/file"),
    ] {
        world.server.answers(302, &[("location", STORAGE)], "");
        assert_eq!(world.app.stream(media).await.unwrap().as_str(), STORAGE);
        let asked = world.server.asked();
        assert_eq!(asked.last().unwrap().url, format!("https://synthwaves.test{path}"));
    }
}

#[tokio::test]
async fn a_server_may_keep_its_files_in_any_r2_account_or_serve_them_itself() {
    let world = opened_with(Some("42.sig"));
    for place in [
        "https://music.0123456789abcdef.r2.cloudflarestorage.com/k",
        "https://music.0123456789abcdef.eu.r2.cloudflarestorage.com/k",
        "https://synthwaves.test/media/k?signature=s",
    ] {
        world.server.answers(302, &[("location", place)], "");
        let link = world.app.stream(Media::Song(5)).await.map(String::from);
        assert_eq!(link.as_deref(), Ok(place));
    }
}

#[tokio::test]
async fn nothing_streams_from_anywhere_else() {
    let world = opened_with(Some("42.sig"));
    for place in [
        "https://evil.test/a.mp3",
        "http://bucket.91ca54d7850d252a697743ed85f8491b.r2.cloudflarestorage.com/k",
        "https://r2.cloudflarestorage.com.evil.test/k",
        "https://evilr2.cloudflarestorage.com/k",
        "http://synthwaves.test/media/k",
        "https://synthwaves.test.evil.test/media/k",
        "/session/new",
    ] {
        world.server.answers(302, &[("location", place)], "");
        assert_eq!(
            world.app.stream(Media::Song(5)).await,
            Err(Error::Unreadable),
            "{place}"
        );
    }
}

#[tokio::test]
async fn a_song_with_no_file_is_not_found() {
    let world = opened_with(Some("42.sig"));
    world.server.answers(404, &[], "");
    assert_eq!(world.app.stream(Media::Song(5)).await, Err(Error::NotFound));
}

#[tokio::test]
async fn a_cover_comes_with_its_type_and_only_a_picture_is_one() {
    let world = opened_with(Some("42.sig"));
    world.server.answers(200, &[("content-type", "image/jpeg")], "jpg");
    let cover = world.app.cover(3).await.unwrap();
    assert_eq!(
        (cover.content_type.as_str(), cover.bytes.as_slice()),
        ("image/jpeg", b"jpg".as_slice())
    );
    assert_eq!(world.server.asked()[0].url, "https://synthwaves.test/web/covers/3");

    for kind in ["text/html", "image/svg+xml"] {
        world.server.answers(200, &[("content-type", kind)], "<svg onload=1>");
        assert_eq!(world.app.cover(3).await, Err(Error::Unreadable), "{kind}");
    }
}

#[tokio::test]
async fn subtitles_come_as_text() {
    let world = opened_with(Some("42.sig"));
    world.server.answers(200, &[], "WEBVTT\n\nHóla");
    assert_eq!(world.app.subtitles(7, 2).await.as_deref(), Ok("WEBVTT\n\nHóla"));
    assert_eq!(
        world.server.asked()[0].url,
        "https://synthwaves.test/web/videos/7/subtitles/2"
    );
}
