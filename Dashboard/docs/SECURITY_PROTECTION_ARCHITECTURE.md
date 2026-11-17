# LearnIsphere – DRM, Screen Capture & Intellectual Property Protection Architecture

This document outlines the multi-layered security architecture implemented to protect LearnIsphere's course videos, interactive materials, and proprietary PDF documents against unauthorized recording, screenshotting, and redistribution.

---

## 1. Threat Model & Platform Reality Matrix

In web applications running inside desktop browsers, no client-side JavaScript or HTML5 implementation can 100% prevent physical analog recording (e.g., an external mobile phone or optical camera pointed at the monitor) or external hardware capture cards (e.g., HDMI splitters stripping HDCP). 

However, by combining **Hardware Multi-DRM (Widevine & FairPlay)**, **Cryptographic Playback Licensing**, **Dynamic Forensic Watermarking**, **Screen Capture & Focus Detection**, and **OS-Level Mobile Sandboxing**, LearnIsphere makes unauthorized capture significantly harder, traceably identifiable, and legally actionable.

### Platform Protection Matrix

| Platform / Environment | Video Protection Scheme | Screen Recording Behavior | Screenshot Capture Behavior | Forensic Watermark |
| :--- | :--- | :--- | :--- | :--- |
| **Apple Safari (macOS / iOS)** | Apple FairPlay DRM (CMAF/cbcs) | **Black frames** (OS-level hardware pipeline) | **Black frames** (macOS Quartz compositor blackout) | Active (moving badge + diagonal pattern) |
| **Google Chrome (Desktop)** | Widevine Modular DRM + Short-lived JWT | DRM stream; pauses on window blur / capture event | Intercepted shortcuts; moving forensic stamp | Active (moving badge + diagonal pattern) |
| **Microsoft Edge (Windows)** | Microsoft PlayReady & Widevine DRM | Hardware-accelerated DRM blackout on supported GPUs | Intercepted shortcuts; moving forensic stamp | Active (moving badge + diagonal pattern) |
| **Android Native Mobile App** | Google Widevine L1 + `FLAG_SECURE` | **Completely blocked** (black screen output) | **Completely blocked** ("Can't take screenshot due to security policy") | Active |
| **iOS Native Mobile App** | Apple FairPlay + `AVPlayerLayer` | **Blocked** (`UIScreen.main.isCaptured` privacy blackout) | **Blocked** (OS compositor blinds frame) | Active |

---

## 2. Video Screen Recording & Multi-DRM Architecture

### A. Mux Multi-DRM Delivery
LearnIsphere delivers all recorded course lessons via **Mux Video** with signed playback policies and CMAF/cbcs encryption:
1. **Widevine DRM**: For Chrome, Edge, Firefox, and Android devices.
2. **FairPlay Streaming (FPS)**: For Safari and native iOS applications.
3. **PlayReady DRM**: For Windows Edge and modern smart devices.

### B. Signed Authorization & Cryptographic Token Claims
Direct video URLs (raw `.mp4` or `.m3u8` without tokens) are **never** exposed. The Django API authenticates the enrolled student and signs short-lived (RS256 JWT) tokens containing:
- `sub`: The Mux playback ID.
- `aud`: Audience restriction (`v` for video, `t` for thumbnail, `s` for storyboard).
- `exp`: Short-lived expiration (15 to 60 minutes).
- `sid`: Unique student session nonce.
- `uid`: Unique authenticated student database ID.
- `drm`: Multi-DRM enforcement flag.

### C. Dynamic Forensic Watermarking
To counter software-based recording and analog cameras, a dynamic moving watermark overlay is rendered continuously over the video canvas:
- **Identity Binding**: Displays the student's verified full name, registered email address, student ID, and live UTC clock.
- **Dynamic 9-Quadrant Jitter**: Automatically shifts position across 9 random quadrants of the player every 10–14 seconds with subtle randomized pixel jitter (±12px). This prevents static crop filters and automated watermark removal algorithms.
- **Diagonal Repeating Underlay**: Renders a subtle, non-intrusive diagonal repeating pattern across the entire player canvas at low opacity (`0.045`). Any partial clip or video crop retains student identification.

---

## 3. Screen Capture & Screenshot Deterrence

### A. Keystroke & Shortcut Interception
The player listens on the capturing phase of `keydown` events to suppress standard capture shortcuts:
- `PrintScreen` (Key code 44)
- Windows Snipping Tool (`Meta + Shift + S` / `Ctrl + Shift + S`)
- macOS Screen Capture (`Cmd + Shift + 3 / 4 / 5`)
- Print Shortcut (`Ctrl + P` / `Cmd + P`)
- Save Shortcut (`Ctrl + S` / `Cmd + S`)
- Developer Tools (`F12`, `Ctrl + Shift + I / J / C`, `Cmd + Alt + I`)

When intercepted, a high-visibility security alert pill is displayed: *"Screenshots and screen recording shortcuts are disabled on protected course content."*

### B. Display Capture & Window Blur Shield (`ScreenCaptureGuard`)
- Listens to `window.addEventListener("blur")` and `document.addEventListener("visibilitychange")`.
- When an enrolled student switches focus to an external screen capture tool (e.g., OBS, Snipping Tool, QuickTime) or minimizes the window, playback immediately pauses.
- An obsidian privacy shield blinds the player canvas:
  > *"Playback Paused – Content Protected. Screen capture, mirroring, or window focus change detected. LearnIsphere video streams are protected by Multi-DRM (Widevine and FairPlay). Please return to this window to resume learning."*

### C. CSS Print & Selection Suppression
- The entire player and document viewer trees enforce `user-select: none; -webkit-user-select: none; -webkit-touch-callout: none;`.
- Context menus (`onContextMenu={(e) => e.preventDefault()}`) and dragging (`onDragStart={(e) => e.preventDefault()}`) are suppressed.
- Global `@media print` rules set `body, html { display: none !important; }` to blank out prints.

---

## 4. Protected PDF & Document Screen Capture Security

### A. Short-Lived Private AWS S3 Presigned URLs
- Lesson PDFs and study guides reside in private AWS S3 buckets.
- Students never receive long-lived or direct bucket URLs.
- Django generates single-use presigned GET URLs with a 5-minute TTL.

### B. Security Headers
All document access requests return strict security headers:
```http
Content-Disposition: inline; filename="document.pdf"
Cache-Control: no-store, private
X-Content-Type-Options: nosniff
```

### C. Protected Document Viewer with Diagonal Watermarking
- When viewed, PDFs are framed with `#toolbar=0&navpanes=0&scrollbar=1` to disable the browser's default PDF toolbar (hiding native download and print buttons).
- A 24-tile repeating diagonal forensic watermark overlay (`CONFIDENTIAL · student@example.com · ID #123 · DO NOT REDISTRIBUTE`) is rendered directly over the viewer canvas.
- Downloading is conditionally gated: if `lesson.download_allowed` is `false`, download controls are blocked both in the UI and at the backend API with HTTP 403.

---

## 5. Native Mobile Application Architecture (Android & iOS)

For the highest tier of hardware protection, native mobile apps provide operating-system-level guarantees against recording.

### Android Implementation (Kotlin)

On Android, setting `FLAG_SECURE` on the window prevents all screen recording, screenshotting, and task switcher previews at the SurfaceFlinger compositor layer:

```kotlin
package com.learnisphere.app

import android.os.Bundle
import android.view.WindowManager
import androidx.appcompat.app.AppCompatActivity

class LessonPlayerActivity : AppCompatActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        
        // Block screen recording, screenshots, and recents thumbnail caching
        window.setFlags(
            WindowManager.LayoutParams.FLAG_SECURE,
            WindowManager.LayoutParams.FLAG_SECURE
        )
        setContentView(R.layout.activity_lesson_player)
    }

    override fun onResume() {
        super.onResume()
        // Re-enforce FLAG_SECURE on activity resume
        window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
    }
}
```

### iOS Implementation (Swift)

On iOS, video streaming through `AVPlayerLayer` automatically enables FairPlay DRM protection. In addition, the app monitors `UIScreen.capturedDidChangeNotification` to blind the screen if the user starts screen recording or AirPlay mirroring:

```swift
import UIKit
import AVKit

class LessonPlayerViewController: UIViewController {
    private var player: AVPlayer?
    private var privacyOverlayView: UIView?

    override func viewDidLoad() {
        super.viewDidLoad()
        setupScreenCaptureObserver()
    }

    private func setupScreenCaptureObserver() {
        NotificationCenter.default.addObserver(
            self,
            selector: #selector(screenCaptureStatusChanged),
            name: UIScreen.capturedDidChangeNotification,
            object: nil
        )
    }

    @objc private func screenCaptureStatusChanged() {
        if UIScreen.main.isCaptured {
            // Screen recording or AirPlay mirroring active -> Obscure playback
            showPrivacyShield()
            player?.pause()
        } else {
            hidePrivacyShield()
        }
    }

    private func showPrivacyShield() {
        if privacyOverlayView == nil {
            let overlay = UIView(frame: view.bounds)
            overlay.backgroundColor = .black
            let label = UILabel()
            label.text = "Playback paused: Screen recording is not permitted."
            label.textColor = .white
            label.textAlignment = .center
            label.translatesAutoresizingMaskIntoConstraints = false
            overlay.addSubview(label)
            NSLayoutConstraint.activate([
                label.centerXAnchor.constraint(equalTo: overlay.centerXAnchor),
                label.centerYAnchor.constraint(equalTo: overlay.centerYAnchor)
            ])
            view.addSubview(overlay)
            privacyOverlayView = overlay
        }
    }

    private func hidePrivacyShield() {
        privacyOverlayView?.removeFromSuperview()
        privacyOverlayView = nil
    }

    deinit {
        NotificationCenter.default.removeObserver(self)
    }
}
```

---

## 6. Verification & Automated Test Coverage

The security mechanisms are covered by automated unit and integration test suites:
- `commerce.tests.MuxAndS3IntegrationTests.test_drm_multi_scheme_and_forensic_watermarking`:
  - Verifies signed playback bundle contains `widevine`, `fairplay`, and `playready` endpoints.
  - Verifies student identity (email, student ID, session nonce, timestamp) in the forensic watermark.
  - Confirms enrollment revocation (`active=False`) immediately denies playback token generation with HTTP 403.
- `commerce.tests.MuxAndS3IntegrationTests.test_private_s3_pdf_upload_and_enrolled_student_access`:
  - Confirms unenrolled students are rejected with HTTP 403.
  - Confirms `Cache-Control: no-store, private` and `X-Content-Type-Options: nosniff` headers.
  - Confirms unauthorized download queries are blocked with HTTP 403 when `lesson.download_allowed=False`.
