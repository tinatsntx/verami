"""Fail a build before it can mix staging identity with production services."""
import os
import sys
from urllib.parse import urlsplit


def validate(env):
    kind = env.get("VERAMI_ENVIRONMENT")
    if kind not in ("production", "staging"):
        raise ValueError("Select a configured Verami build environment.")
    origins = [env.get("VERAMI_API_ORIGIN", ""), env.get("VERAMI_WEB_ORIGIN", "")]
    for value in origins:
        url = urlsplit(value)
        if (url.scheme != "https" or not url.hostname or "." not in url.hostname
                or url.hostname.endswith(".invalid") or url.username or url.password
                or url.port is not None or url.path or url.query or url.fragment):
            raise ValueError("Set complete HTTPS staging origins in Local.xcconfig; paths, credentials, and placeholders are not allowed.")
    staging = kind == "staging"
    if env.get("PRODUCT_BUNDLE_IDENTIFIER") != ("app.verami.ios.staging" if staging else "app.verami.ios"):
        raise ValueError("Bundle identifier does not match the build environment.")
    if env.get("VERAMI_CALLBACK_SCHEME") != ("verami-staging" if staging else "verami"):
        raise ValueError("Sign-in callback does not match the build environment.")
    if staging:
        if any(urlsplit(x).hostname in {"api.verami.app", "intake.verami.app", "verami.app", "www.verami.app"} for x in origins):
            raise ValueError("Staging builds must not use production services.")
    elif origins != ["https://api.verami.app", "https://intake.verami.app"]:
        raise ValueError("Production builds must use the canonical Verami origins.")


if __name__ == "__main__":
    try:
        validate(os.environ)
    except ValueError as error:
        print(f"error: {error}", file=sys.stderr)
        sys.exit(1)
