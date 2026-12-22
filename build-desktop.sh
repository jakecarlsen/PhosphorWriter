#!/usr/bin/env bash
# PhosphorWrite — Turnkey One-Command Native Desktop Builder (macOS & Fedora Linux)
# Usage: bash build-desktop.sh
set -euo pipefail

# Automatically switch to the folder containing this script (no manual cd needed)
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

echo "============================================================"
echo "  PhosphorWrite — Turnkey Native Desktop Installer Builder"
echo "============================================================"
echo "Working directory: $SCRIPT_DIR"

if [ ! -f "package.json" ]; then
  echo "Error: package.json not found next to build-desktop.sh."
  echo "Make sure you unzipped the full PhosphorWrite project folder."
  exit 1
fi

OS="$(uname -s)"

# 1. Load common macOS / Rust PATHs if already installed
[ -f "$HOME/.cargo/env" ] && source "$HOME/.cargo/env"
[ -x "/opt/homebrew/bin/brew" ] && eval "$(/opt/homebrew/bin/brew shellenv)"
[ -x "/usr/local/bin/brew" ] && eval "$(/usr/local/bin/brew shellenv)"
export NVM_DIR="$HOME/.nvm"
[ -s "$NVM_DIR/nvm.sh" ] && . "$NVM_DIR/nvm.sh"

# 2. Platform prerequisites
if [ "$OS" = "Darwin" ]; then
  echo "[1/5] Checking macOS build tools..."
  if ! xcode-select -p >/dev/null 2>&1; then
    echo "Installing Apple Command Line Tools (approve the macOS popup, then re-run this script when finished)..."
    xcode-select --install
    exit 0
  fi

  if ! command -v node >/dev/null 2>&1; then
    if ! command -v brew >/dev/null 2>&1; then
      echo "Installing Homebrew..."
      /bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"
      [ -x "/opt/homebrew/bin/brew" ] && eval "$(/opt/homebrew/bin/brew shellenv)"
      [ -x "/usr/local/bin/brew" ] && eval "$(/usr/local/bin/brew shellenv)"
    fi
    echo "Installing Node.js via Homebrew..."
    brew install node
  fi
elif [ "$OS" = "Linux" ]; then
  echo "[1/5] Checking Fedora / Linux build libraries..."
  if command -v dnf >/dev/null 2>&1; then
    sudo dnf install -y nodejs npm webkit2gtk4.1-devel openssl-devel curl wget file libappindicator-gtk3-devel librsvg2-devel gcc gcc-c++ make pkg-config
  else
    echo "Non-Fedora Linux detected: ensure Node.js, gcc, and WebKitGTK 4.1 dev packages are installed."
  fi
else
  echo "Unsupported OS: $OS"
  exit 1
fi

# 3. Rust toolchain
echo "[2/5] Checking Rust (cargo)..."
if ! command -v cargo >/dev/null 2>&1; then
  echo "Installing Rust..."
  curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y
  source "$HOME/.cargo/env"
  if [ -f "$HOME/.zshrc" ] && ! grep -q '.cargo/bin' "$HOME/.zshrc"; then
    echo 'export PATH="$HOME/.cargo/bin:$PATH"' >> "$HOME/.zshrc"
  fi
fi

echo "Using Node $(node -v), npm $(npm -v), $(rustc --version)"

# 4. Project dependencies & Tauri initialization
echo "[3/5] Installing application packages..."
npm install --legacy-peer-deps
if [ ! -d "node_modules/@tauri-apps/cli" ]; then
  npm install -D @tauri-apps/cli --legacy-peer-deps
fi

if [ ! -d "src-tauri" ]; then
  echo "[4/5] Initializing native Tauri v2 wrapper..."
  npx tauri init --ci \
    --app-name "PhosphorWrite" \
    --window-title "PhosphorWrite" \
    --frontend-dist "../dist" \
    --dev-url "http://localhost:3000" \
    --before-dev-command "npm run dev" \
    --before-build-command "npm run build"
else
  echo "[4/5] Tauri wrapper already initialized."
fi

# Ensure a valid non-default bundle identifier and crisp window defaults (Tauri v2 rejects com.tauri.dev)
node -e '
  const fs = require("fs");
  const path = "src-tauri/tauri.conf.json";
  const conf = JSON.parse(fs.readFileSync(path, "utf8"));
  conf.productName = "PhosphorWrite";
  conf.version = "1.0.0";
  conf.identifier = "com.phosphorwrite.editor";
  conf.app = conf.app || {};
  conf.app.security = { ...(conf.app.security || {}), csp: null };
  conf.app.windows = [
    {
      title: "PhosphorWrite",
      width: 1360,
      height: 860,
      minWidth: 390,
      minHeight: 600,
      resizable: true
    }
  ];
  fs.writeFileSync(path, JSON.stringify(conf, null, 2));
'

if [ -f "public/pwa-512x512.png" ]; then
  npx tauri icon public/pwa-512x512.png
fi

# 5. Compile native release bundle
echo "[5/5] Compiling native desktop installer (first build takes 2-4 minutes)..."
APPIMAGE_EXTRACT_AND_RUN=1 npx tauri build

echo ""
echo "Build complete!"
if [ "$OS" = "Darwin" ]; then
  echo "Your macOS installer is ready in: src-tauri/target/release/bundle/dmg/"
  open src-tauri/target/release/bundle/dmg/
elif [ "$OS" = "Linux" ]; then
  echo "Your Fedora packages are ready in:"
  echo "  RPM:      src-tauri/target/release/bundle/rpm/"
  echo "  AppImage: src-tauri/target/release/bundle/appimage/"
fi
