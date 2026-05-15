# Setup

If you've never set up a Node project on this machine before, start here.
If you have Node 20+, pnpm 9+, and Git, skip ahead to README.md.

## macOS

### 1. Install Homebrew (if you don't have it)

```bash
/bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"
```

### 2. Install Git

```bash
brew install git
```

### 3. Install nvm

```bash
brew install nvm
mkdir -p ~/.nvm
```

Add to `~/.zshrc` (or `~/.bashrc`):

```
export NVM_DIR="$HOME/.nvm"
[ -s "$(brew --prefix nvm)/nvm.sh" ] && \. "$(brew --prefix nvm)/nvm.sh"
```

Restart your shell.

### 4. Install Node 20

```bash
nvm install 20
nvm use 20
nvm alias default 20
```

### 5. Install pnpm via corepack

```bash
corepack enable
corepack prepare pnpm@latest --activate
```

Verify: `pnpm --version` (should be 9.x or later).

### 6. Get an Anthropic API key

Grab a Builders Day key from 1Password (see the `builders-day` skill, or ask
in `#builders-day-q22026`). Put it in `.env` at the repo root:

```
ANTHROPIC_API_KEY=sk-ant-...
```

### 7. Install Claude Desktop and/or Claude Code

- Claude Desktop: https://claude.ai/download
- Claude Code: https://claude.com/claude-code

### 8. Run the project installer

```bash
bash scripts/install.sh
```

## Linux (Ubuntu/Debian)

Same as macOS except:

- Skip Homebrew.
- `sudo apt install git curl build-essential`
- nvm: `curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.39.7/install.sh | bash` then restart your shell.
- Everything from step 4 onward is identical.

## Windows

Use WSL2 with Ubuntu. Then follow the Linux instructions inside WSL. The
install script edits Claude Desktop's config under your Windows user — see
[TROUBLESHOOTING.md](./TROUBLESHOOTING.md) if it can't find it.

## Verifying setup

```bash
node --version    # v20.x or higher
pnpm --version    # 9.x or higher
git --version
```

If all three are happy, run `bash scripts/install.sh`.

## Uninstall

`bash scripts/uninstall.sh` reverses everything the install did: removes the
CLAUDE.md block, removes the MCP config entry, optionally removes the local
DB (asks first). Node, pnpm, and nvm stay — those are yours to keep.
