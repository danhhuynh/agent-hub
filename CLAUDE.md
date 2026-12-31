# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Rules

- Phản hồi bằng tiếng Việt.
- Không thêm comment chỉ để giải thích code. Không dùng trick lỏ (hack, workaround đối phó); sửa đúng nguyên nhân.
- Làm task trong git worktree riêng, đặt ngoài repo tại `../agent-hub-worktrees/<tên>`, không sửa trực tiếp trên `main`.
- Không chạy script nằm bên trong folder ẩn (dot folder) như `.claude`.
- Chỉ tắt process do chính mình mở, bằng PID (`kill <pid>`) hoặc dừng task nền. Không dùng `pkill` / `killall`: máy còn server hub của session khác, và trên macOS option đặt sau mẫu (`pkill -f "node server.mjs" -n`) bị hiểu là mẫu thứ hai, tắt mọi process có `-n` trong dòng lệnh.
- Xong task thì tự commit, push và tạo PR, không cần hỏi lại. PR phải kèm ảnh chụp.
- PR giải quyết issue thì ghi `Closes #N` trong body. Sau khi merge, kiểm tra bằng `gh issue view N`; nếu issue còn mở thì tự close.

## Commands

Node 22+, không có `package.json`, không build, không cài dependency. Repo cũng không có linter hay test suite.

```bash
node server.mjs                                  # http://localhost:4777
PORT=4778 node server.mjs                        # chạy trong worktree, tránh đụng bản đang chạy
for f in *.mjs site*.js; do node --check "$f"; done   # kiểm tra cú pháp
```

- Env: `PORT`, `ROOT` (thư mục gợi ý khi thêm project, mặc định `~/Desktop`), `PERM` (permission mode, mặc định `acceptEdits`).
- Sửa `server.mjs` phải restart server; `index.html` và `site*.js` chỉ cần reload trang.
- `site-street.js` không phụ thuộc three.js nên import được trong Node để kiểm tra bố cục lô và mô phỏng xe (script kiểm tra tạm để ngoài repo).
- `?demo#/dash/site` dựng công trường bằng dữ liệu giả; `?demo=mortar,plaster` chọn hành động; `?demo=lots` hoặc `?demo=lots:9,1,3` dựng nhiều project. Thêm `&weather=storm` (id trong `site-weather.js`) để ép thời tiết.

### Ảnh chụp cho PR

Repo trên GitHub, còn UI hiển thị session thật đọc từ `~/.claude`. Chạy server với `HOME` tạm để ảnh không lộ dữ liệu thật:

Chọn cổng còn trống: session khác có thể đang chạy server riêng, khi đó server mới chết với `EADDRINUSE` và ảnh sẽ chụp nhầm bản của họ.

```bash
HOME=$(mktemp -d) PORT=4799 node server.mjs
"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --headless=new --user-data-dir=$(mktemp -d) \
  --use-angle=swiftshader --enable-unsafe-swiftshader --window-size=1600,1000 --virtual-time-budget=8000 \
  --screenshot=/đường/dẫn/shot.png 'http://localhost:4799/?demo=lots#/dash/site'
```

Chrome headless có thể không tự thoát sau khi ghi ảnh; kill đúng PID của nó khi file đã có. Ảnh được commit vào `docs/` và nhúng trong PR bằng URL `raw.githubusercontent.com/danhhuynh/agent-hub/<commit-sha>/docs/...`.

## Architecture

`server.mjs` (HTTP server, chỉ dùng Node stdlib) ↔ `index.html` (toàn bộ UI, vanilla JS) ↔ CLI `claude`.

### Job và streaming

- Mỗi lần chạy là một process `claude -p --output-format stream-json` (hoặc shell cho `!cmd`), giữ trong map `jobs` trên server. Browser chỉ attach qua `/jobs/:id/stream` (NDJSON, replay từ index N rồi theo live), nên đóng tab không dừng job.
- Duyệt quyền: CLI gọi MCP tool trong `perm-mcp.mjs` → `POST /perm` (request treo) → UI trả lời qua `/perm/answer`. Câu trả lời cho `AskUserQuestion` được gửi ngược về dưới dạng message deny.

### Dữ liệu

- Lịch sử session không do hub lưu mà đọc từ `~/.claude/projects/<path đã thay ký tự đặc biệt bằng ->/<sid>.jsonl`. File có thể nhiều MB nên chỉ đọc đầu/đuôi (`slice`).
- State riêng của hub nằm cạnh `server.mjs` và bị gitignore: `projects.json`, `titles.json`, `forks.json`, `tasks.json`, `works.json`, `notes.json`, `temps.json`, `templates.json`, `uploads/`, `workspace/`. Worktree mới vì thế chưa có project nào ngoài "Tác vụ chung".
- Chat tạm (`temps.mjs`, `temps.json`): session có sid đặt trước bằng `--session-id`; `purgeTemps` xoá transcript, `session-env`, `file-history`, uploads và tên sau 30 phút kể từ lượt cuối. Không có đầu việc, không fork, không Task mode.
- CLI không lưu con trỏ cha khi fork session, nên quan hệ fork nằm trong `forks.json`.
- Task mode: session gốc viết block ` ```task-plan `, mỗi bước là một fork cắt tại message đó, kết quả đọc từ ` ```step-result ` / ` ```task-close ` sau khi process kết thúc (`syncTask`). Định dạng các block này là hợp đồng giữa prompt phía UI và parser phía server.
- Đầu việc (`works.mjs`, `works.json`) gom nhiều session dùng chung memory và tiến độ; khác với Task mode. Session ghi qua MCP tool `work_update` → `POST /works/update`; đầu lượt server gắn khối `<work-context>` vào cuối prompt nếu `rev` mới hơn lần session đó thấy: lần đầu là mục lục, sau đó chỉ phần thay đổi (`rev` từng mục, `gone`, `since`); session bị nén ngữ cảnh thì nhận lại mục lục. Nội dung dài đọc qua `work_read` → `POST /works/read`. `promptOf` và `noSh` bỏ khối này khi đọc transcript; prompt bắt đầu bằng `/` không được gắn.

### View Công trường

`index.html` lazy-import `site.js` và điều khiển vòng đời qua `mount` / `update` / `unmount`. `site.js` (cảnh, công nhân, camera) dùng `site-actions.js` (hoạt ảnh từng việc), `site-road.js` (dựng đường, xe), `site-rain.js` (mưa, vũng nước, sét), `site-street.js` và `site-weather.js` (logic thuần).

**Phong cách bắt buộc: chibi.** Mọi đồ hoạ, vật thể, chữ và hoạt ảnh mới trong công trường phải theo phong cách chibi như công nhân và bảng giao việc: khối tròn trịa mập mạp (bo góc lớn, extrude có bevel), tỉ lệ đầu to thân ngắn, màu pastel tươi, viền nâu đậm dày (`#4a2c17`), chữ to đậm màu trắng viền đậm, điểm xuyết đồ dễ thương (mũ bảo hộ, mặt cười, má hồng, bu-lông tròn). Hoạt ảnh nảy, lắc nhẹ, không cứng. Tránh khối vuông vức, chữ mảnh, màu xỉn. Làm xong phải chụp ảnh và tự soi lại xem đã đúng chibi chưa trước khi commit. Việc của công nhân đi theo chuỗi: `actOf` trong `server.mjs` phân loại tool cuối thành `act` → `RUN_ACT` trong `site.js` → hành động trong `site-actions.js`.

## Ràng buộc

- File tĩnh phục vụ theo allowlist `STATIC` trong `server.mjs`; thêm module mới phải thêm vào đó.
- Giữ các chốt bảo mật: bind `127.0.0.1`, kiểm tra Host và Origin, giới hạn `/file` trong project bằng `realpath`, chỉ reveal chứ không `open` file. Ngoài project chỉ được reveal file sinh ra sau khi session bắt đầu (`bornIn`), không xem nội dung. `/active` chỉ gửi loại hành động, không gửi input của tool.
- Giữ nguyên tắc không dependency; three.js r160 được vendor trong `vendor/`.
- UI bằng tiếng Việt. Commit và tiêu đề PR theo dạng `feat(site): mô tả tiếng Việt`.
- `README.md` mô tả hành vi người dùng thấy được (bảng việc của công nhân, env, vai trò file); cập nhật khi thay đổi những thứ đó.
