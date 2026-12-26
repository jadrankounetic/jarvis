#!/bin/bash
# Gradi APK "Kućni ekran" (kamera + ekran.html) alatima iz Ubuntua/Debiana:
#   apt-get install libandroid-23-java android-sdk-platform-23 aapt apksigner zipalign dalvik-exchange
# Pokretanje:  PROXY=https://… CAMERA=192.168.… PLACE="Mjesto;45.8;16.0" KEYSTORE=put.jks KEYPASS=… ./build.sh izlaz.apk
# (PLACE: mjesto vremenske prognoze — ime;širina;dužina. Kao ni adrese, ne upisuje se u repozitorij.)
# Adrese i ključ za potpis ne spremaju se u repozitorij. Za nadogradnju bez brisanja aplikacije treba isti ključ i veći versionCode.
# Prije izrade pokreni ./test.sh (provjera snimanja bez Androida).
set -euo pipefail
cd "$(dirname "$0")"; OUT=$(realpath -m "$1"); B=$(mktemp -d); JAR=/usr/lib/android-sdk/platforms/android-23/android.jar; PKG=io/github/jadrankounetic/kucniekran
mkdir -p "$B/gen/$PKG" "$B/cls" "$B/stub" "$B/res/drawable-xhdpi" "$B/dex"; cp -r res/values "$B/res/"; cp ../icons/icon-192.png "$B/res/drawable-xhdpi/icon.png"
cat > "$B/gen/$PKG/Config.java" <<J
package io.github.jadrankounetic.kucniekran;
final class Config { static final String PAGE = "https://jadrankounetic.github.io/jarvis/ekran.html", PROXY = "${PROXY:-}", CAMERA = "${CAMERA:-}", PLACE = "${PLACE:-}"; }
J
J="javac -nowarn -encoding UTF-8 -source 8 -target 8 -Xlint:-options"
$J -bootclasspath "$JAR" -d "$B/stub" stub/android/webkit/*.java stub/android/view/*.java
$J -bootclasspath "$JAR" -cp "$B/stub" -d "$B/cls" src/$PKG/*.java "$B/gen/$PKG/Config.java"
dalvik-exchange --dex --min-sdk-version=26 --output="$B/dex/classes.dex" "$B/cls"
aapt package -f -M AndroidManifest.xml -S "$B/res" -I "$JAR" -F "$B/a.apk"
(cd "$B/dex" && aapt add "$B/a.apk" classes.dex >/dev/null)
zipalign -f 4 "$B/a.apk" "$B/b.apk"
apksigner sign --ks "$KEYSTORE" --ks-pass env:KEYPASS --min-sdk-version 26 --out "$OUT" "$B/b.apk"; rm -f "$OUT.idsig"
apksigner verify --min-sdk-version 26 "$OUT"; rm -rf "$B"; ls -l "$OUT"
