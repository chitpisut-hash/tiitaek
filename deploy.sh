#!/bin/bash
# deploy.sh — เอาเกม "ตี้แตก" ขึ้น GitHub Pages
# วิธีใช้ (รันเองใน Terminal):   bash deploy.sh            → repo ชื่อ tiitaek
#                               bash deploy.sh ชื่ออื่น    → เปลี่ยนชื่อ repo (ชื่อนี้อยู่ในลิงก์)
# รันซ้ำได้ทุกครั้งที่แก้เกม: จะ commit + push ของใหม่ให้ แล้วเว็บอัปเดตเองใน 1–2 นาที
set -euo pipefail
cd "$(dirname "$0")"

REPO_NAME="${1:-tiitaek}"
GH_VER="2.107.0"

# ---------- 1) หา GitHub CLI: ใช้ของในเครื่องถ้ามี ไม่งั้นดาวน์โหลดตัวทางการมาไว้ใน tools/ ----------
if command -v gh >/dev/null 2>&1; then
  GH="gh"
else
  ARCH="$(uname -m)"; [ "$ARCH" = "x86_64" ] && ARCH="amd64"
  GH="tools/gh_${GH_VER}_macOS_${ARCH}/bin/gh"
  if [ ! -x "$GH" ]; then
    echo "▶ ดาวน์โหลด GitHub CLI v${GH_VER} (${ARCH}) จาก github.com/cli/cli ..."
    mkdir -p tools/dl
    BASE="https://github.com/cli/cli/releases/download/v${GH_VER}"
    ZIP="gh_${GH_VER}_macOS_${ARCH}.zip"
    curl -fsSL -o "tools/dl/${ZIP}" "${BASE}/${ZIP}"
    curl -fsSL -o "tools/dl/checksums.txt" "${BASE}/gh_${GH_VER}_checksums.txt"
    # ตรวจ checksum กับไฟล์ทางการ ไม่ตรง = หยุดทันที
    (cd tools/dl && grep " ${ZIP}\$" checksums.txt | shasum -a 256 -c -)
    unzip -q -o "tools/dl/${ZIP}" -d tools
  fi
fi

# ---------- 2) ล็อกอิน GitHub (ครั้งแรกครั้งเดียว) ----------
if ! "$GH" auth status --hostname github.com >/dev/null 2>&1; then
  echo "▶ ล็อกอิน GitHub: จะมีรหัส 8 ตัวขึ้นมา กด Enter แล้ววางรหัสในเบราว์เซอร์ → Authorize"
  "$GH" auth login --hostname github.com --git-protocol https --web
fi
"$GH" auth setup-git --hostname github.com >/dev/null   # ให้ git push ใช้สิทธิ์จากการล็อกอินนี้
OWNER="$("$GH" api user --jq .login)"
echo "▶ บัญชี GitHub: ${OWNER}"

# ---------- 3) commit ไฟล์ล่าสุด ----------
[ -d .git ] || git init -q
git symbolic-ref HEAD refs/heads/main 2>/dev/null || true
if ! git config user.name >/dev/null; then
  git config user.name "$("$GH" api user --jq '.name // .login')"
fi
if ! git config user.email >/dev/null; then
  git config user.email "$("$GH" api user --jq .id)+${OWNER}@users.noreply.github.com"
fi
git add -A
if git diff --cached --quiet; then
  echo "▶ ไม่มีไฟล์เปลี่ยน ข้ามการ commit"
else
  git commit -q -m "อัปเดตเกม ตี้แตก ($(date '+%Y-%m-%d %H:%M'))" \
    -m "Co-Authored-By: Claude Opus 5.5 (1M context) <noreply@anthropic.com>"
  echo "▶ commit แล้ว"
fi
git branch -M main

# ---------- 4) สร้าง repo (ครั้งแรก) หรือ push ของใหม่ ----------
if "$GH" repo view "${OWNER}/${REPO_NAME}" >/dev/null 2>&1; then
  git remote get-url origin >/dev/null 2>&1 || git remote add origin "https://github.com/${OWNER}/${REPO_NAME}.git"
  git push -q -u origin main
  echo "▶ push ขึ้น ${OWNER}/${REPO_NAME} แล้ว"
else
  "$GH" repo create "${REPO_NAME}" --public --source=. --remote=origin --push \
    --description "ตี้แตก — เกมปาร์ตี้มือถือเครื่องเดียว ใบ้คำ ทายเพลง E-Melody วงล้อ เศรษฐีวงเหล้า"
  echo "▶ สร้าง repo ${OWNER}/${REPO_NAME} (public) แล้ว"
fi

# ---------- 5) เปิด GitHub Pages จาก branch main ----------
if ! "$GH" api "repos/${OWNER}/${REPO_NAME}/pages" >/dev/null 2>&1; then
  "$GH" api -X POST "repos/${OWNER}/${REPO_NAME}/pages" -f "source[branch]=main" -f "source[path]=/" >/dev/null
  echo "▶ เปิด GitHub Pages แล้ว"
fi
URL="$("$GH" api "repos/${OWNER}/${REPO_NAME}/pages" --jq .html_url)"

echo "▶ รอเว็บ build (ปกติ 30 วินาที – 2 นาที) ..."
STATUS="pending"
for _ in $(seq 1 40); do
  STATUS="$("$GH" api "repos/${OWNER}/${REPO_NAME}/pages/builds/latest" --jq .status 2>/dev/null || echo pending)"
  [ "$STATUS" = "built" ] && break
  [ "$STATUS" = "errored" ] && { echo "✗ build ไม่ผ่าน ดูรายละเอียดที่ https://github.com/${OWNER}/${REPO_NAME}/actions"; exit 1; }
  sleep 5
done

echo ""
if [ "$STATUS" = "built" ]; then
  echo "✅ ขึ้นเว็บแล้ว: ${URL}"
else
  echo "⏳ ยัง build ไม่เสร็จ ลองเปิดอีกสักครู่: ${URL}"
fi
echo "   เปิดลิงก์นี้บนมือถือ → แชร์ → เพิ่มลงหน้าจอโฮม"
