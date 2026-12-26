#!/bin/bash
# Provjera snimanja na računalu, bez Androida: ./test.sh
set -euo pipefail
cd "$(dirname "$0")"; T=$(mktemp -d); trap 'rm -rf "$T"' EXIT; P=src/io/github/jadrankounetic/kucniekran
javac -nowarn -encoding UTF-8 -d "$T" $P/{B64,Rtsp,Mp4,Recorder,Motion}.java test/TestSnimanja.java test/TestVeze.java
java -Dstdout.encoding=UTF-8 -Djava.io.tmpdir="$T" -cp "$T" io.github.jadrankounetic.kucniekran.TestSnimanja "$@"
java -Dstdout.encoding=UTF-8 -cp "$T" io.github.jadrankounetic.kucniekran.TestVeze
