# FaceAuth Browser Guard Extension

This folder contains the hybrid Chrome extension for:

- Milestone 1: protected-site face unlock for normal users
- Milestone 2: separate user proctoring flow with on-the-spot registration
- Admin-only protected-site management dashboard

## Load Unpacked

1. Start the Flask backend:

```powershell
conda activate face_auth
python run_backend.py
```

2. Open `chrome://extensions`
3. Enable `Developer mode`
4. Click `Load unpacked`
5. Select this `chrome-extension` folder

## Use It

1. Click the extension icon in Chrome.
2. Choose `Visit Website` to open the admin dashboard.
3. On first use, register the admin through face auth.
4. On later visits, the admin must verify by face auth before the dashboard opens.
5. Inside the dashboard, add protected sites and assign the user who must verify before entry.
6. When a normal user opens a protected site, the tab is redirected automatically to the user verification page.
7. That user verification page contains only the verification flow and no management controls.
8. Choose `Proctoring` from the extension popup to open the separate user proctoring page.
9. The user registers on the spot there, then starts proctoring for the active site.

## Notes

- Default backend URL: `http://127.0.0.1:5000/api`
- Extension pages are now React-based and bundled locally into the JS files beside each HTML page.
- Protected-site rules are stored in extension storage.
- The side panel is no longer used.
- Camera capture happens only in dedicated extension pages.
- The proctoring page should remain open during the active session because it owns the live camera stream.
- `chrome://` pages and other restricted Chrome surfaces cannot be redirected or protected by the extension.
