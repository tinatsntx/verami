"""Release guards must fail before an incorrectly routed app can be built."""
import importlib.util
import pathlib
import unittest

spec = importlib.util.spec_from_file_location(
    "environment", pathlib.Path(__file__).with_name("validate-environment.py")
)
environment = importlib.util.module_from_spec(spec)
spec.loader.exec_module(environment)


class EnvironmentTests(unittest.TestCase):
    def settings(self, staging=True):
        return {
            "VERAMI_ENVIRONMENT": "staging" if staging else "production",
            "PRODUCT_BUNDLE_IDENTIFIER": "app.verami.ios.staging" if staging else "app.verami.ios",
            "VERAMI_CALLBACK_SCHEME": "verami-staging" if staging else "verami",
            "VERAMI_API_ORIGIN": "https://staging-api.example.com" if staging else "https://api.verami.app",
            "VERAMI_WEB_ORIGIN": "https://staging-web.example.com" if staging else "https://intake.verami.app",
        }

    def test_complete_environments(self):
        environment.validate(self.settings())
        environment.validate(self.settings(False))

    def test_staging_rejects_production_and_malformed_origins(self):
        for field in ("VERAMI_API_ORIGIN", "VERAMI_WEB_ORIGIN"):
            for value in (
                "https://api.verami.app", "https://intake.verami.app", "https://verami.app",
                "https://www.verami.app", "https://API.VERAMI.APP", "https://unconfigured.invalid",
                "http://staging.example.com", "https://staging.example.com/path",
                "https://user:secret@staging.example.com", "https://staging.example.com:443",
                "https://staging.example.com?token=secret", "https://staging.example.com#fragment",
                "https://staging.example.com/", "", "$(UNDEFINED_SETTING)",
            ):
                with self.subTest(field=field, value=value):
                    settings = self.settings()
                    settings[field] = value
                    with self.assertRaises(ValueError):
                        environment.validate(settings)

    def test_identity_and_callback_cannot_cross_environments(self):
        for staging in (True, False):
            for field in ("VERAMI_ENVIRONMENT", "PRODUCT_BUNDLE_IDENTIFIER", "VERAMI_CALLBACK_SCHEME",
                          "VERAMI_API_ORIGIN", "VERAMI_WEB_ORIGIN"):
                with self.subTest(staging=staging, field=field):
                    settings = self.settings(staging)
                    settings[field] = self.settings(not staging)[field]
                    with self.assertRaises(ValueError):
                        environment.validate(settings)


if __name__ == "__main__":
    unittest.main()
