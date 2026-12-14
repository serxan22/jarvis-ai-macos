#!/bin/bash
set -euo pipefail
umask 077
MODE="${1:-update}"
if [ "$MODE" != update ] && [ "$MODE" != --install ] && [ "$MODE" != --rollback ]; then
  echo "İstifadə: bash update.command [--rollback]" >&2; exit 1
fi
if [ "$(uname -s)" != Darwin ]; then
  echo "Bu quraşdırıcı macOS üçündür." >&2; exit 1
fi
SOURCE="$(cd "$(dirname "$0")" && pwd -P)"
if [ "$MODE" != --rollback ] && [ ! -f "$SOURCE/app/package.json" ]; then
  echo "ZIP-i aç və update.command faylını çıxarılan JarvisAI qovluğundan işə sal." >&2; exit 1
fi
target="$HOME/Documents/JarvisAI"
live="$target/JARVIS AI.app"
data="$HOME/Library/Application Support/JARVIS AI"
if [ -L "$target" ] || [ -L "$live" ]; then
  echo "Quraşdırma ünvanı simvolik keçid ola bilməz." >&2; exit 1
fi
if [ "$MODE" = --install ]; then
  if [ -e "$live" ]; then echo "JARVIS mövcuddur. update.command aç."; exit 1; fi
  if [ -e "$target" ] && [ "$SOURCE" != "$target" ] && [ ! -f "$target/.jarvis-project" ]; then
    echo "Documents/JarvisAI başqa fayllar saxlayır. Quraşdırma dayandı." >&2; exit 1
  fi
elif [ "$MODE" = update ] || [ -e "$live" ]; then
  if [ ! -d "$live" ] || [ "$(/usr/bin/plutil -extract CFBundleIdentifier raw "$live/Contents/Info.plist" 2>/dev/null || true)" != com.serxan.jarvisai ]; then
    echo "$live ünvanında mövcud JARVIS quraşdırması tapılmadı." >&2; exit 1
  fi
fi
mkdir -p "$target"
lock="$target/.update-lock"
if ! mkdir "$lock" 2>/dev/null; then
  echo "Başqa yeniləmə aktivdir. Quraşdırmanı bağlayıb yenidən yoxla." >&2; exit 1
fi
stage=''
backup=''
swapped=0
cleanup(){
  if [ "$swapped" -eq 1 ] && [ -n "$backup" ] && [ -d "$backup/JARVIS AI.app" ]; then
    echo "Yeniləmə dayanıb. Əvvəlki tətbiq bərpa edilir." >&2
    if [ -e "$live" ]; then
      /bin/mv "$live" "$stage/Failed-JARVIS.app" || true
    fi
    if [ -n "$backup" ] && [ -d "$backup/JARVIS AI.app" ] && [ ! -e "$live" ]; then
      /bin/mv "$backup/JARVIS AI.app" "$live" && /usr/bin/open "$live" || true
    fi
  fi
  if [ -n "$stage" ] && [ -d "$stage" ]; then /bin/rm -rf "$stage"; fi
  /bin/rmdir "$lock" 2>/dev/null || true
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM HUP
stage="$(mktemp -d "$target/.jarvis-update.XXXXXXXX")"
quit_old(){
  local running
  running="$(/usr/bin/osascript -e 'application id "com.serxan.jarvisai" is running' 2>/dev/null || echo unknown)"
  if [ "$running" = false ]; then return; fi
  /usr/bin/osascript -e 'tell application id "com.serxan.jarvisai" to quit' >/dev/null 2>&1 || true
  for i in $(seq 1 25); do
    running="$(/usr/bin/osascript -e 'application id "com.serxan.jarvisai" is running' 2>/dev/null || echo unknown)"
    if [ "$running" = false ]; then return; fi
    sleep 1
  done
  echo "JARVIS hələ açıqdır. Menyu panelindən bağla və yenidən işə sal." >&2; exit 1
}
save_current(){
  backup="$(mktemp -d "$target/backup-$(date +%Y%m%d-%H%M%S).XXXXXXXX")"
  if [ -f "$data/jarvis.sqlite" ]; then
    DATA_DB="$data/jarvis.sqlite" BACKUP_DB="$backup/jarvis.sqlite" node --input-type=module - <<'JS'
import { DatabaseSync,backup } from 'node:sqlite';
const source=new DatabaseSync(process.env.DATA_DB,{readOnly:true});
try{await backup(source,process.env.BACKUP_DB);}finally{source.close();}
JS
  fi
  swapped=1
  /bin/mv "$live" "$backup/JARVIS AI.app"
}
if [ "$MODE" = --rollback ]; then
  if [ ! -f "$target/.last-jarvis-backup" ]; then echo "Əvvəlki tətbiq üçün ehtiyat nüsxə tapılmadı." >&2; exit 1; fi
  base="$(cat "$target/.last-jarvis-backup")"
  if [[ ! "$base" =~ ^backup-[0-9]{8}-[0-9]{6}\.[a-zA-Z0-9]+$ ]]; then echo "Ehtiyat nüsxə ünvanı yanlışdır." >&2; exit 1; fi
  previous="$target/$base/JARVIS AI.app"
  if [ -L "$target/$base" ] || [ -L "$previous" ] || [ ! -d "$previous" ]; then echo "Ehtiyat tətbiq tapılmadı." >&2; exit 1; fi
  if [ "$(/usr/bin/plutil -extract CFBundleIdentifier raw "$previous/Contents/Info.plist" 2>/dev/null || true)" != com.serxan.jarvisai ]; then
    echo "Ehtiyat tətbiqin identifikatoru uyğun deyil." >&2; exit 1
  fi
  /usr/bin/ditto "$previous" "$stage/Restored.app"
  if [ -d "$live" ]; then
    quit_old
    backup="$(mktemp -d "$target/backup-$(date +%Y%m%d-%H%M%S).XXXXXXXX")"
    swapped=1
    /bin/mv "$live" "$backup/JARVIS AI.app"
  fi
  /bin/mv "$stage/Restored.app" "$live"
  /usr/bin/open "$live"
  swapped=0
  echo "Əvvəlki tətbiq bərpa edildi. Cari yaddaş qovluğu istifadə olunur."
  exit 0
fi
if [ "$(/usr/bin/sw_vers -productVersion | /usr/bin/cut -d. -f1)" -lt 13 ]; then
  echo "JARVIS AI üçün macOS 13 və ya daha yeni versiya lazımdır." >&2; exit 1
fi
case "$(uname -m)" in
  arm64) ARCH=arm64; NODE_SHA=ff6e17d4874b76d272212b908cc020d6e815fba5a6c7eaaa06add725840307fd ;;
  x86_64)
    if [ "$(/usr/sbin/sysctl -in sysctl.proc_translated 2>/dev/null || true)" = 1 ]; then
      echo "Terminal Rosetta rejimində açılıb. Yerli rejimdə yenidən işə sal." >&2; exit 1
    fi
    ARCH=x64; NODE_SHA=977614af0504c81045e7fd85596dbca0e5f951b96681516dadafedcca8c447f7 ;;
  *) echo "Prosessor dəstəklənmir." >&2; exit 1 ;;
esac
node_version=v24.22.3
node_file="node-$node_version-darwin-$ARCH.tar.gz"
echo "Mac $(/usr/bin/sw_vers -productVersion) · $ARCH"
echo "İmzalama və sınaq üçün təcrid edilmiş qovluq hazırlanır."
/usr/bin/curl --proto '=https' --tlsv1.2 -fSL --connect-timeout 20 --retry 2 "https://nodejs.org/dist/$node_version/$node_file" -o "$stage/$node_file"
(cd "$stage" && printf '%s  %s\n' "$NODE_SHA" "$node_file" | /usr/bin/shasum -a 256 -c -)
/usr/bin/tar -xzf "$stage/$node_file" -C "$stage"
export PATH="$stage/node-$node_version-darwin-$ARCH/bin:$PATH"
mkdir -p "$stage/project/app"
source_items=(tests docs README.md package.json package-lock.json build.mjs update.command install.command start.command .jarvis-project)
app_items=(assets lib ui main.mjs preload.cjs package.json package-lock.json)
for item in "${source_items[@]}"; do /usr/bin/ditto --norsrc --noextattr "$SOURCE/$item" "$stage/project/$item"; done
for part in "${app_items[@]}"; do /usr/bin/ditto --norsrc --noextattr "$SOURCE/app/$part" "$stage/project/app/$part"; done
mkdir "$stage/project/app/native"
/usr/bin/ditto --norsrc --noextattr "$SOURCE/app/native/JarvisNative.swift" "$stage/project/app/native/JarvisNative.swift"
cd "$stage/project"
npm ci --no-audit --no-fund --ignore-scripts
npm --prefix app ci --no-audit --no-fund --ignore-scripts
node --test tests/*.test.mjs
onnx="$stage/project/app/node_modules/onnxruntime-node/bin/napi-v3"
test -f "$onnx/darwin/$ARCH/onnxruntime_binding.node"
/bin/rm -rf "$onnx/linux" "$onnx/win32"
if [ "$ARCH" = arm64 ]; then /bin/rm -rf "$onnx/darwin/x64"; else /bin/rm -rf "$onnx/darwin/arm64"; fi
node build.mjs "$stage/out"
built="$stage/out/JARVIS AI-darwin-$ARCH/JARVIS AI.app"
mkdir "$stage/probe"
probe="$stage/probe"
echo "Yeni paket sınaq profili ilə açılır."
/usr/bin/open -n "$built" --args --jarvis-release-probe "--jarvis-probe-dir=$probe"
for i in $(seq 1 50); do
  if [ -s "$probe/release-result.json" ]; then break; fi
  sleep 1
done
if [ ! -s "$probe/release-result.json" ] || ! node -e 'process.exit(require(process.argv[1]).ok ? 0 : 1)' "$probe/release-result.json"; then
  echo "Yeni tətbiqin açılışı təsdiqlənmədi. Mövcud tətbiq toxunulmaz qaldı." >&2; exit 1
fi
if [ "$MODE" = update ]; then
  quit_old
  save_current
fi
/bin/mv "$built" "$live"
if [ "$MODE" = update ]; then
  printf '%s\n' "$(basename "$backup")" > "$stage/last-backup"
fi
/usr/bin/open "$live"
if [ "$MODE" = update ]; then
  /bin/mv -f "$stage/last-backup" "$target/.last-jarvis-backup"
fi
swapped=0
# Update the source only after the signed application and isolated launch checks succeed.
for item in "${source_items[@]}"; do /usr/bin/ditto --norsrc --noextattr "$stage/project/$item" "$target/$item"; done
for part in "${app_items[@]}"; do /usr/bin/ditto --norsrc --noextattr "$stage/project/app/$part" "$target/app/$part"; done
/usr/bin/ditto --norsrc --noextattr "$stage/project/app/native/JarvisNative.swift" "$target/app/native/JarvisNative.swift"
if [ "$MODE" = --install ] && [ ! -f "$data/models/jarvis-whisper-v1" ]; then
  echo "Ayarlar bölməsindən lokal aktivləşdirmə modelini endir."
fi
echo "JARVIS AI 2.1 hazırdır: $live"
if [ -n "$backup" ]; then echo "Ehtiyat nüsxə: $backup"; fi
