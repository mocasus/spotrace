import pathlib
import sys

manifest_path = pathlib.Path("android/app/src/main/AndroidManifest.xml")
if not manifest_path.exists():
    print("Manifest not found:", manifest_path)
    sys.exit(1)

text = manifest_path.read_text(encoding="utf-8")

perms = [
    'android.permission.INTERNET',
    'android.permission.ACCESS_NETWORK_STATE',
    'android.permission.FOREGROUND_SERVICE',
    'android.permission.FOREGROUND_SERVICE_DATA_SYNC',
    'android.permission.WAKE_LOCK',
    'android.permission.POST_NOTIFICATIONS',
    'android.permission.REQUEST_IGNORE_BATTERY_OPTIMIZATIONS',
    'android.permission.REQUEST_INSTALL_PACKAGES',
]

perm_block = []
for p in perms:
    if p not in text:
        perm_block.append(f'    <uses-permission android:name="{p}" />')

if perm_block:
    anchor = "</manifest>"
    text = text.replace(anchor, "\n".join(perm_block) + "\n" + anchor)

services = """
        <service
            android:name=".SpotMonitorService"
            android:enabled="true"
            android:exported="false"
            android:foregroundServiceType="dataSync" />

        <service
            android:name=".SpotMediaListenerService"
            android:label="SpotRace Spotify Listener"
            android:exported="true"
            android:permission="android.permission.BIND_NOTIFICATION_LISTENER_SERVICE">
            <intent-filter>
                <action android:name="android.service.notification.NotificationListenerService" />
            </intent-filter>
        </service>
"""

if "SpotMonitorService" not in text:
    anchor = "</application>"
    text = text.replace(anchor, services + "    " + anchor)

manifest_path.write_text(text, encoding="utf-8")

# Ensure FileProvider cache-path includes cacheDir/updates for OTA APK install
fp_path = pathlib.Path("android/app/src/main/res/xml/file_paths.xml")
if fp_path.exists():
    fp_text = fp_path.read_text(encoding="utf-8")
    if 'cache-path' not in fp_text:
        fp_text = fp_text.replace("</paths>", '    <cache-path name="my_cache_images" path="." />\n</paths>')
        fp_path.write_text(fp_text, encoding="utf-8")
else:
    fp_path.parent.mkdir(parents=True, exist_ok=True)
    fp_path.write_text(
        '<?xml version="1.0" encoding="utf-8"?>\n'
        '<paths xmlns:android="http://schemas.android.com/apk/res/android">\n'
        '    <external-path name="my_images" path="." />\n'
        '    <cache-path name="my_cache_images" path="." />\n'
        '</paths>\n',
        encoding="utf-8",
    )

print("Patched AndroidManifest.xml and file_paths.xml cleanly.")
