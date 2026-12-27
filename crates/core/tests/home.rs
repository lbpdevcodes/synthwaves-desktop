use synthwaves_core::{Error, Home};

fn read(typed: &str) -> Result<String, Error> {
    typed.parse::<Home>().map(|home| home.to_string())
}

#[test]
fn an_address_is_read_as_people_type_it() {
    for (typed, meant) in [
        ("music.example.com", "https://music.example.com"),
        ("  Music.Example.com/ ", "https://music.example.com"),
        (
            "https://music.example.com/albums/3?page=2#top",
            "https://music.example.com",
        ),
        ("music.example.com:8443", "https://music.example.com:8443"),
    ] {
        assert_eq!(read(typed).as_deref(), Ok(meant), "{typed}");
    }
}

#[test]
fn a_server_on_this_computer_needs_no_https() {
    for (typed, meant) in [
        ("localhost:8787", "http://localhost:8787"),
        ("http://127.0.0.1:8787", "http://127.0.0.1:8787"),
        ("[::1]:8787", "http://[::1]:8787"),
        ("https://localhost:8787", "https://localhost:8787"),
    ] {
        assert_eq!(read(typed).as_deref(), Ok(meant), "{typed}");
    }
}

#[test]
fn a_password_is_never_sent_in_the_open_or_to_a_host_in_disguise() {
    for typed in [
        "",
        "   ",
        "not an address",
        "http://music.example.com",
        "http://localhost.evil.test",
        "ftp://music.example.com",
        "https://synthwaves.fm@evil.test",
    ] {
        assert_eq!(read(typed), Err(Error::NotAnAddress), "{typed}");
    }
}
