# Android APK Build Guide (Windows 11 + VS Code PowerShell)

No Android Studio is required. You only need Node.js 18+, Java JDK 17, and Android Command-Line Tools / SDK installed at `C:\Users\<YourUser>\AppData\Local\Android\Sdk`.

## 1. Point the Frontend to Your HTTPS Backend

Create `frontend/.env.production`:
```env
VITE_API_BASE_URL=https://your-deployed-mika-backend.example.com
```
> **Important:** Because `frontend/capacitor.config.ts` enforces `androidScheme: 'https'` and `allowMixedContent: false`, an installed Android APK must talk to an **HTTPS** backend URL (not `http://localhost:8787`).

## 2. Build & Package the Debug APK

Run these commands from the project root in the VS Code integrated PowerShell terminal:

```powershell
cd frontend
npm install
npm run build
npx cap add android
npx cap sync android
```

Set your local Android SDK path and compile the APK:

```powershell
"sdk.dir=C:/Users/$env:USERNAME/AppData/Local/Android/Sdk" | Set-Content -Encoding ASCII android/local.properties
cd android
.\gradlew.bat assembleDebug
```

If `gradlew.bat` or `gradle/wrapper/` is ever missing after `npx cap add android`, extract the Capacitor template directly from `node_modules/@capacitor/cli/assets/android-template.tar.gz`.

Your APK will be generated at:
`frontend/android/app/build/outputs/apk/debug/app-debug.apk`

## 3. Android Microphone & Permissions Note (Honest Scope)
- **Foreground Listening Only**: The app uses WebView foreground microphone/speech APIs when you tap the mic button.
- **Background Listening Not Enabled**: Always-on background wake-word listening requires a native Android foreground service (`FOREGROUND_SERVICE_MICROPHONE`) and OS-level notification, which is **not** implemented in Milestone 03.
- **Offline Behavior**: If the phone loses internet connection, Mika still opens, animates, and displays cached conversations while clearly stating that online AI replies are temporarily unavailable.
