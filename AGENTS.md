# AGENTS.md — Hướng dẫn cho AI Coding Agents

## 1. Kiến trúc & Công nghệ

- Template **Pure Capacitor Web Native Wrapper**: Vite + React 19 + TypeScript Strict + Tailwind CSS v4 (`@tailwindcss/vite`).
- **Tuyệt đối KHÔNG** cài đặt hoặc sử dụng các gói `@ionic/*`.
- Tổ chức theo **Feature-Based Hybrid**:
  - `src/config/env.ts`: validate biến môi trường fail-fast bằng `zod`.
  - `src/lib/utils.ts`: helper `cn()` kết hợp `clsx` và `tailwind-merge`.
  - `src/features/<feature>/{api,components,schemas,services,types}`: tách biệt native bridge, schema `zod`, logic và UI.

## 2. Quy tắc Capacitor & Android/iOS

- Cấu hình gốc trong `capacitor.config.ts` (`appId: com.template.capacitor`, `webDir: dist`).
- Chỉ bật `server.url` khi có biến môi trường `CAP_LIVE_RELOAD=1`.
- Xử lý vùng an toàn (notch/navigation bar) bằng `SystemBars` (`insetsHandling: 'native'`) và CSS `env(safe-area-inset-*)`.
- Không ghi `org.gradle.java.home` vào `android/gradle.properties`; không commit `android/local.properties`.

## 3. Quy tắc Môi trường & Script

- Giữ nguyên `PORT=8000` trong `.env` và `.env.example`; chỉ truyền `PORT` tạm thời qua env tiến trình con khi test.
- Trên Windows PowerShell, luôn dùng `npm.cmd` / `npx.cmd` hoặc `cmd /c` (tránh `npm.ps1` bị chặn).
- Mọi lệnh Android/Gradle phải chạy qua `node scripts/jdk-env.mjs -- ...` để tự chọn JDK 21+ phù hợp.
- `npm run dev` tự khởi động/tái sử dụng Android Emulator + Vite HMR (`CAP_LIVE_RELOAD=1`) và tự động dọn dẹp khi thoát (tắt Vite, khôi phục `capacitor.config.json`, gỡ `adb reverse`, dừng Gradle daemon, tắt emulator nếu do chính phiên này spawn); dùng `npm run clean` để dọn thủ công và `npm run dev:web` cho web preview thuần.
- Dùng `node scripts/launch-emulator.mjs` (hỗ trợ `EMULATOR_HEADLESS=1` và `adb reverse`) để khởi chạy emulator riêng lẻ.

## 4. Kiểm tra Bắt buộc Trước Khi Hoàn Thành

1. `npm.cmd run type-check` — không lỗi TypeScript strict.
2. `npm.cmd run lint` — không lỗi ESLint.
3. `npm.cmd run format:check` — chuẩn Prettier + Tailwind class sorting.
4. `npm.cmd run build` — build thành công `dist/`.
5. `node scripts/jdk-env.mjs --check` — xác nhận nhận đúng JDK 21+ và Android SDK.
6. Chỉ giữ đúng 4 file `.md`: `README.md`, `AGENTS.md`, `CLAUDE.md`, `.github/pull_request_template.md`.
