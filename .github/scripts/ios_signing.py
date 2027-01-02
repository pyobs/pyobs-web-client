"""Sets manual signing with the profile PROFILE_NAME in the Release configuration of the iOS app (testflight.yml)."""

import os
import re
from pathlib import Path

project = Path("ios/App/App.xcodeproj/project.pbxproj")
automatic = "\t\t\t\tCODE_SIGN_STYLE = Automatic;\n"

text = project.read_text()
releases = re.findall(r"\t\t[0-9A-F]{24} /\* Release \*/ = \{.*?\n\t\t\};\n", text, flags=re.S)
app = [block for block in releases if f"PRODUCT_BUNDLE_IDENTIFIER = {os.environ['BUNDLE_ID']};" in block]
if len(app) != 1 or automatic not in app[0]:
    raise SystemExit("::error::no single Release configuration of the app with automatic signing in the Xcode project")

profile = os.environ["PROFILE_NAME"].replace('"', "")
manual = (
    "\t\t\t\tCODE_SIGN_STYLE = Manual;\n"
    '\t\t\t\t"CODE_SIGN_IDENTITY[sdk=iphoneos*]" = "Apple Distribution";\n'
    f'\t\t\t\tPROVISIONING_PROFILE_SPECIFIER = "{profile}";\n'
)
project.write_text(text.replace(app[0], app[0].replace(automatic, manual)))
