# Face Authentication & Surveillance System

A comprehensive desktop application for secure biometric authentication and real-time surveillance. Built with a modern tech stack combining the power of **Python** for AI processing and **Electron + React** for a sleek, responsive user interface.

## 🚀 Features

-   **Biometric Authentication**: Secure 1:N face recognition login with anti-spoofing liveness checks.
-   **Real-Time Surveillance**: Monitor live camera feeds to detect and identify multiple faces simultaneously against watchlists.
-   **User Management**: Register, view, and manage users with ease.
-   **Collections**: Group users into custom collections (e.g., "Employees", "VIPs", "Blocklist") for targeted surveillance.
-   **Smart Alerts**: Visual indicators (Green/Red bounding boxes) for known vs. unknown individuals.
-   **Adjustable Security**: Fine-tune facial similarity thresholds and liveness sensitivity.

---

## 🛠️ Technology Stack

### **Backend (The Brain)**
-   **Language**: Python 3.10+
-   **Framework**: Flask (REST API)
-   **Database**: SQLite (Lightweight, local storage)
-   **Computer Vision**: OpenCV, MTCNN (Face Detection)
-   **AI Model**: FaceNet (InceptionResnetV1) for 512D facial embeddings
-   **Liveness Detection**: Custom texture and motion analysis

### **Frontend (The Face)**
-   **Framework**: Electron (Desktop wrapper)
-   **UI Library**: React 19 + Vite (Fast, modern web capability)
-   **Styling**: Tailwind CSS v4 (Utility-first design)
-   **Icons**: Lucide React

---

## 📋 Prerequisites

Before you begin, ensure you have the following installed on your system:

1.  **Node.js** (v18 or higher) & **npm** - [Download Here](https://nodejs.org/)
2.  **Python** (v3.10 or higher) - [Download Here](https://www.python.org/)
3.  **Anaconda** or **Miniconda** (Recommended for Python environment management) - [Download Here](https://www.anaconda.com/)

---

## ⚙️ Installation & Setup Guide

Follow these steps to set up the project locally.

### 1. Clone the Repository

```bash
git clone https://github.com/Ris-9/Face-Auth-Web-Exe.git
cd Face-Auth-Web-Exe
```

### 2. Backend Setup (Python)

The backend handles all heavy lifting—AI inference, database operations, and API requests.

**Option A: Using Conda (Recommended)**

```bash
# Create a new conda environment
conda create -n face_auth python=3.10

# Activate the environment
conda activate face_auth

# Install dependencies
pip install -r requirements.txt
```

**Option B: Using Python Virtual Environment (Standard)**

```bash
# Create virtual environment
python -m venv venv

# Activate it
# Windows:
venv\Scripts\activate
# Linux/Mac:
source venv/bin/activate

# Install dependencies
pip install -r requirements.txt
```

### 3. Frontend Setup (Electron/React)

The frontend is located in the `Electron-WebApp` folder.

```bash
cd Electron-WebApp

# Install Node modules
npm install
```

---

## ▶️ Running the Application

To run the full system, you need **two** terminals open: one for the backend and one for the frontend.

### Terminal 1: Start the Backend API

```bash
# Make sure you are in the root folder and your env is active
python run_backend.py
```
*You should see: `Starting server on http://localhost:5000`*

### Terminal 2: Start the Frontend App

```bash
cd Electron-WebApp

# Start the React development server (Vite)
npm run dev

# In a separate split terminal (or new window), launch the Electron wrapper
npm run electron-start
```
*The application window should appear.*

---

## 📦 Building the Executable

To create a standalone `.exe` file for distribution:

1.  Ensure your `Electron-WebApp` configuration is correct.
2.  Run the build command inside the `Electron-WebApp` folder:

```bash
cd Electron-WebApp
npm run dist
```

3.  The output installer/executable will be generated in the `Electron-WebApp/release` folder (e.g., `Surveillance System Setup 1.0.0.exe`).

> **Note**: The Python backend is currently external. For a fully portable app, you would typically bundle the Python executable using PyInstaller and spawn it from Electron, or keep ensuring the user runs the backend script alongside the app.

---

## 🧩 Installing the Chrome Extension

To use the browser extension component for protected sites and browser proctoring:

1. Open Chrome and go to `chrome://extensions/`
2. Enable **Developer mode** in the top right corner.
3. Click "Load unpacked" and select the `chrome-extension` folder from this project.
4. The extension will install. As an admin, you can now configure protected sites.

> **Note**: The extension requires the backend API (`run_backend.py`) to be running.


---

## 📖 Usage Guide

### 1. Registration
1.  Navigate to the **Register** tab.
2.  Enter a unique **Username**.
3.  Look at the camera. Ensure good lighting.
4.  Click **Register**. The system will capture your embedding and save it.

### 2. Surveillance Mode
1.  Navigate to the **Surveillance** tab.
2.  **Create a Collection**: Click "New", name it (e.g., "Office Team").
3.  **Add Members**: Select the collection, click "Members", and check the users you want to monitor.
4.  **Start**: Click **Start Surveillance**. The camera feed will now live-track faces.
    -   **Green Box**: Face matches a collection member (High Confidence).
    -   **Red Box**: Face is unknown or low confidence.
5.  **Adjust Threshold**: Use the slider to strictness. Higher (0.85+) = Fewer false positives. Lower (0.60) = Easier detection.

---

## 🔧 Configuration

### Database
The SQLite database is located at `backend/face_auth.db`. You can view it using any SQLite viewer (e.g., DB Browser for SQLite).

### API Configuration
-   **Host/Port**: Configured in `run_backend.py` (Default: `localhost:5000`)
-   **Model Parameters**: Adjusted in `backend/face_recognition_module.py` (e.g., MTCNN thresholds).

---

## ❓ Troubleshooting

**Q: The camera isn't working?**
A: Ensure no other app (Zoom, Teams) is using the webcam. Restart the backend if needed.

**Q: "Backend not connected" error?**
A: Make sure `run_backend.py` is running in a separate terminal and printing "Starting server...".

**Q: Liveness detection fails too often?**
A: Ensure good lighting. Avoid holding photos up to the camera. You can adjust `liveness_detection.py` thresholds if strictness is too high.

---

## 📄 License

MIT License. Free for educational and personal use.
