import os
import pathlib
import re
import sys

gradle_path = pathlib.Path("android/app/build.gradle")
if not gradle_path.exists():
    print("build.gradle not found:", gradle_path)
    sys.exit(1)

version_name = os.environ.get("APP_VERSION", "1.1.0")
version_code = os.environ.get("APP_VERSION_CODE", "2")

text = gradle_path.read_text(encoding="utf-8")

# Update versionCode & versionName
text = re.sub(r'versionCode\s+\d+', f'versionCode {version_code}', text, count=1)
text = re.sub(r'versionName\s+"[^"]+"', f'versionName "{version_name}"', text, count=1)

# Add signingConfigs.release if not already present
signing_block = """    signingConfigs {
        release {
            def ksPath = System.getenv("ANDROID_KEYSTORE_PATH")
            if (ksPath != null && !ksPath.isEmpty()) {
                storeFile file(ksPath)
                storeType "PKCS12"
                storePassword System.getenv("ANDROID_KEYSTORE_PASSWORD")
                keyAlias System.getenv("ANDROID_KEY_ALIAS")
                keyPassword System.getenv("ANDROID_KEY_PASSWORD")
            }
        }
    }
    buildTypes {
        release {
            minifyEnabled false
            shrinkResources false
            if (System.getenv("ANDROID_KEYSTORE_PATH")) {
                signingConfig signingConfigs.release
            }
            proguardFiles getDefaultProguardFile('proguard-android-optimize.txt'), 'proguard-rules.pro'
        }
    }"""

if "signingConfigs" not in text:
    new_text, count = re.subn(
        r'    buildTypes\s*\{[\s\S]*?\n    \}',
        signing_block,
        text,
        count=1,
    )
    if count == 0:
        print("ERROR: Could not locate buildTypes block in build.gradle")
        sys.exit(1)
    text = new_text

gradle_path.write_text(text, encoding="utf-8")
print(f"Patched build.gradle cleanly: v{version_name} ({version_code}) with release signing config.")
