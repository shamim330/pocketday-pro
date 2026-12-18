#!/bin/bash
set -e; cd "$(dirname "$0")/../.."; O=$(mktemp -d); javac -encoding UTF-8 -d $O android/app/src/main/java/com/pocketday/pro/BackupCodec.java test/java/BackupCodecTest.java; java -cp $O com.pocketday.pro.BackupCodecTest
