# Capacitor Template (`com.template.capacitor`)

Template ứng dụng di động **Pure Capacitor Web Native Wrapper** (tuyệt đối không sử dụng `@ionic/*`), xây dựng trên nền tảng **Vite 8 + React 19 + TypeScript Strict + Tailwind CSS v4**.

## 1. Giới thiệu & Kiến trúc

- **Capacitor**: `@capacitor/core@^9.2.0`, `@capacitor/cli@^9.2.0`, `@capacitor/android@^9.2.0`, `@capacitor/ios@^9.2.0`
- **Native Plugins**: `@capacitor/app@^9.0.3`, `@capacitor/device@^9.0.3` (kèm web preview fallback)
- **Web Stack**: `react@^19.3.1`, `vite@^8.4.5`, `typescript@^6.0.3`, `tailwindcss@^4.3.5` (`@tailwindcss/vite`), `zod@^4.6.7`, `clsx@^2.1.1`, `tailwind-merge@^3.7.3`, `lucide-react@^1.95.0`
- **Android Native**: Gradle `9.7.1`, Android Gradle Plugin `9.4.1`, `minSdkVersion = 26`, `compileSdkVersion = 37`, `targetSdkVersion = 37`
- **Safe Area & System Bars**: Cấu hình `plugins.SystemBars.insetsHandling = 'native'` trong `capacitor.config.ts` kết hợp `viewport-fit=cover` và `env(safe-area-inset-*)` trong `src/index.css`.

## 2. Yêu cầu hệ thống & Cài đặt

- **Node.js**: `26.x` (xem `.nvmrc`) và `npm`
- **JDK**: JDK `21+` cho Android / Gradle 9 (script tự bỏ qua Java 8 toàn cục và tự phát hiện JDK 21)
- **Android SDK**: Android SDK Platform & Platform-Tools (`ANDROID_HOME` hoặc tự dò theo hệ điều hành)
- **iOS** _(chỉ macOS)_: Xcode + CocoaPods / SwiftPM

Khởi tạo dự án:

```bash
cp .env.example .env
npm install
npm run build
npx cap sync android
```

> **Lưu ý trên Windows PowerShell**: Luôn dùng `npm.cmd` / `npx.cmd` nếu ExecutionPolicy chặn script `.ps1`.

Biến môi trường mặc định trong `.env`:

```env
PORT=8000
APP_URL=http://localhost:8000
API_BASE_URL=http://localhost:3000/api
ANDROID_JDK_DIR=
ANDROID_AVD=
EMULATOR_HEADLESS=0
```

## 3. Cấu trúc thư mục (Feature-Based Hybrid)

```text
capacitor_template/
├── android/                        # Native Android project (Gradle 9.7.1, API 26–37)
├── scripts/
│   ├── clean.mjs                   # Dọn spawned emulator, Gradle daemon & cap sync sạch
│   ├── dev.mjs                     # Tự bật emulator + Vite HMR + cap run & tự clean khi thoát
│   ├── jdk-env.mjs                 # Tự động chọn JDK 21+ & Android SDK đa nền tảng
│   └── launch-emulator.mjs         # Tự động chọn AVD, boot check & adb reverse
├── src/
│   ├── config/env.ts               # Validate biến môi trường fail-fast với Zod
│   ├── features/example/
│   │   ├── api/nativeDeviceApi.ts  # Wrapper @capacitor/app & @capacitor/device
│   │   ├── components/             # UI Tailwind v4 + clsx/tailwind-merge
│   │   ├── schemas/                # Zod runtime validation schemas
│   │   ├── services/               # Business orchestration layer
│   │   └── types/                  # TypeScript strict interfaces
│   ├── lib/utils.ts                # Helper cn()
│   ├── App.tsx
│   ├── index.css                   # @import "tailwindcss" + safe-area-inset
│   └── main.tsx
├── capacitor.config.ts             # Conditional live-reload khi CAP_LIVE_RELOAD=1
└── vite.config.ts                  # Đọc PORT từ .env, alias @ -> ./src
```

## 4. Các lệnh phát triển

| Lệnh                              | Mô tả                                                                                |
| --------------------------------- | ------------------------------------------------------------------------------------ |
| `npm run dev`                     | Bật/tái sử dụng emulator, chạy Vite HMR + `cap run android` và tự clean khi thoát    |
| `npm run dev:web`                 | Chạy Vite dev server thuần cho web preview tại cổng `PORT` (mặc định `8000`)         |
| `npm run clean`                   | Dọn spawned emulator, gỡ `adb reverse`, dừng Gradle daemon & `cap sync` không reload |
| `npm run build`                   | Kiểm tra TypeScript và build production vào `dist/`                                  |
| `npm run type-check`              | Chạy `tsc --noEmit` ở chế độ strict                                                  |
| `npm run lint`                    | Kiểm tra ESLint toàn bộ dự án                                                        |
| `npm run format` / `format:check` | Format / kiểm tra format với Prettier + Tailwind plugin                              |
| `npm run jdk:check`               | Kiểm tra JDK & Android SDK được `scripts/jdk-env.mjs` chọn                           |
| `npm run emulator`                | Khởi chạy hoặc tái sử dụng Android Emulator + `adb reverse`                          |
| `npm run android`                 | Build `dist/`, bật emulator, `cap sync android` và `cap run android` với JDK 21+     |
| `npm run android:live`            | Bật emulator và chạy Android với `CAP_LIVE_RELOAD=1` trỏ về `APP_URL`/`PORT`         |
| `npm run ios`                     | Build `dist/`, `cap sync ios` và `cap run ios` (macOS)                               |

## 5. Quản lý JDK & Android Emulator

- **`scripts/jdk-env.mjs`**: Quét JDK đa hệ điều hành (Windows/macOS/Linux), đọc `android/gradle/wrapper/gradle-wrapper.properties` và phiên bản `@capacitor/core`, ưu tiên JDK `21+` cho Capacitor 9 / Gradle 9, tự thiết lập `JAVA_HOME`, `ANDROID_HOME`, `ANDROID_SDK_ROOT` cho tiến trình con, đồng thời bỏ qua ép JDK khi chạy lệnh web hoặc iOS. Hỗ trợ `ANDROID_JDK_DIR` trong `.env`.
- **`scripts/launch-emulator.mjs`**: Kiểm tra `adb devices -l` để tái sử dụng emulator đang chạy, tự chọn AVD khớp kiến trúc host (`x86_64`/`arm64-v8a`) và `minSdkVersion >= 26`, chạy `-accel-check` (fallback `-gpu swiftshader_indirect`), hỗ trợ `EMULATOR_HEADLESS=1` (`-no-window -no-audio`), đợi `sys.boot_completed=1`, thiết lập `adb reverse tcp:<PORT> tcp:<PORT>` và hỗ trợ `--kill-spawned`.

## 6. Quy chuẩn code, Git hooks & Commit

- **TypeScript Strict** + **ESLint 10** + **Prettier 3** (`prettier-plugin-tailwindcss`).
- **Husky + lint-staged + Commitlint**: Tự động kiểm tra `eslint --fix` + `prettier --write` trước khi commit và xác thực message theo chuẩn Conventional Commits (`feat:`, `fix:`, `chore:`, `docs:`, ...).
