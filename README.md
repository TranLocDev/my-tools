# my-tools · `skm` — Skill Manager

CLI cá nhân để **quản lý các repo skill mã nguồn mở** (dạng [benjitaylor/skills](https://github.com/benjitaylor/skills)) và **chọn skill để cài vào workspace của từng project** cho Claude Code, Codex, Cursor, Copilot, Windsurf...

- Không cần cài thư viện phụ thuộc: chỉ cần **Node.js ≥ 18** và **git**.
- Một *skill* là một thư mục có file `SKILL.md`. `skm` tự tìm mọi skill trong repo, kể cả repo chứa nhiều skill lồng nhau.
- Có menu checkbox trong terminal: lọc bằng cách gõ, chọn nhiều skill, chọn nhiều agent đích.
- Mỗi project có file `skills.lock.json` ghi lại skill, repo nguồn và commit đã cài, nên `skm update` cài lại được bản mới nhất.

## Cài đặt

```sh
git clone https://github.com/TranLocDev/my-tools.git
cd my-tools
npm link          # tạo lệnh `skm` toàn cục
```

Nếu không muốn dùng `npm link`, có thể chạy trực tiếp: `node /đường/dẫn/my-tools/bin/skm.js ...`

## Cách dùng nhanh

```sh
# 1. Thêm các repo skill bạn hay dùng (chỉ cần làm 1 lần)
skm repo add benjitaylor/skills
skm repo add https://github.com/anthropics/skills
skm repo add https://github.com/owner/repo/tree/main/skills   # chỉ lấy 1 thư mục con
skm repo add D:/my-local-skills --name my-local                # thư mục trên máy

# 2. Vào project và chọn skill cần cài
cd D:/projects/my-web
skm                 # mở menu chọn skill → chọn agent đích → xác nhận → cài
```

Menu chọn: nhấn **space** để tick từng mục. Nếu nhấn **Enter** khi chưa tick mục nào thì mục đang trỏ (❯) sẽ được chọn.

```
? Chọn skill để cài vào D:\projects\my-web
  ↑↓ di chuyển · space chọn · a chọn tất cả · gõ để lọc · enter xác nhận · esc huỷ
  Lọc: ▏   1 đã chọn
  ── benjitaylor/skills
 ❯ ◉ stageshow — Build faux product UI that looks like a real product…
```

Kết quả, ví dụ khi chọn đích `claude` và `agents`:

```
my-web/
├── .claude/skills/stageshow/SKILL.md ...
├── .agents/skills/stageshow/SKILL.md ...
└── skills.lock.json
```

## Các lệnh

| Lệnh | Mô tả |
|---|---|
| `skm` / `skm install` | Mở menu chọn skill và cài vào thư mục hiện tại |
| `skm install <skill...>` | Cài theo tên, ví dụ `stageshow` hoặc `benjitaylor/skills:stageshow` |
| `skm install --repo <name> --all -y` | Cài toàn bộ skill của một repo, không hỏi lại |
| `skm list` | Liệt kê skill đã cài trong project |
| `skm remove [skill...]` | Gỡ skill (không truyền tên thì mở menu) |
| `skm update` | Pull repo mới nhất và cài lại các skill trong `skills.lock.json` |
| `skm skills [--repo name]` | Xem toàn bộ skill có sẵn |
| `skm repo add <repo>` | Thêm repo: `owner/repo`, URL GitHub, URL git (ssh/https), thư mục local. Tuỳ chọn `--branch`, `--name` |
| `skm repo list` | Danh sách repo |
| `skm repo remove <name>` | Xoá repo và cache của repo đó |
| `skm repo sync [name]` | Clone hoặc pull repo về cache |
| `skm targets` | Các agent đích được hỗ trợ |
| `skm config` | Đường dẫn file config và cache |

**Tuỳ chọn chung:**

- `-d, --dir <path>`: thư mục project, mặc định là thư mục hiện tại
- `-t, --target claude,agents`: agent đích
- `-r, --repo <name>`: chỉ lấy skill từ repo này
- `--all`: cài tất cả skill
- `--no-sync`: không pull repo trước khi cài
- `-y, --yes`: không hỏi xác nhận

### Agent đích (targets)

| Target | Thư mục trong project |
|---|---|
| `claude` | `.claude/skills/` |
| `agents` | `.agents/skills/` (Codex, Cursor, chuẩn chung) |
| `cursor` | `.cursor/skills/` |
| `github` | `.github/skills/` (Copilot) |
| `windsurf` | `.windsurf/skills/` |

Target mặc định là `claude`. Muốn đổi thì sửa `defaultTargets` trong file config.

## Cấu hình

- Config: `~/.skm/config.json`, chứa danh sách repo và `defaultTargets`. Có thể sửa tay.
- Cache repo: `~/.skm/repos/` (clone với `--depth 1`).
- Đổi vị trí bằng biến môi trường `SKM_HOME`.
- Lần chạy đầu, danh sách repo được lấy từ [`repos.default.json`](repos.default.json). Hãy thêm các repo hay dùng vào file này để mang sang máy khác.

```json
{
  "defaultTargets": ["claude", "agents"],
  "repos": [
    { "name": "benjitaylor/skills", "url": "https://github.com/benjitaylor/skills.git", "branch": "" }
  ]
}
```

## Ghi chú

- Khi cài, thư mục `.git` và `node_modules` của skill được bỏ qua. Bản cài cũ cùng tên sẽ bị ghi đè.
- Nếu hai repo có skill trùng tên, hãy dùng dạng `repo:skill`.
- Nên commit `skills.lock.json` vào project để team chạy `skm update` và có cùng bộ skill.

## Cấu trúc mã nguồn

```
bin/skm.js        entrypoint
src/cli.js        phân tích tham số và các lệnh
src/config.js     config, danh sách target, parse repo spec
src/repos.js      clone/pull repo, tìm SKILL.md, đọc frontmatter
src/installer.js  copy skill vào project và ghi skills.lock.json
src/prompt.js     menu checkbox và hỏi xác nhận (không phụ thuộc thư viện)
```
