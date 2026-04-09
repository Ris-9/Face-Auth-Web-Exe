import React, { useEffect, useRef, useState } from 'react';

export function cx(...values) {
  return values.filter(Boolean).join(' ');
}

export function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export async function sendMessage(message) {
  const response = await chrome.runtime.sendMessage(message);
  if (!response?.ok) {
    throw new Error(response?.error || 'Extension request failed');
  }
  return response;
}

export async function fetchJson(url, options = {}) {
  const response = await fetch(url, options);
  const data = await response.json();
  if (!response.ok) {
    throw new Error(data?.message || `Request failed with ${response.status}`);
  }
  return data;
}

export function waitForVideoReady(video, timeoutMs = 3000) {
  return new Promise((resolve, reject) => {
    const startedAt = Date.now();

    const check = () => {
      if (video && video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA && video.videoWidth > 0) {
        resolve();
        return;
      }

      if (Date.now() - startedAt >= timeoutMs) {
        reject(new Error('Camera preview did not become ready in time.'));
        return;
      }

      window.setTimeout(check, 100);
    };

    check();
  });
}

export function useCapturePhoto({ previewHeight = 220 } = {}) {
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const [stream, setStream] = useState(null);
  const [capturedImage, setCapturedImage] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!stream || !videoRef.current) {
      return;
    }

    videoRef.current.srcObject = stream;
    videoRef.current.play().catch(() => {});

    return () => {
      if (videoRef.current) {
        videoRef.current.srcObject = null;
      }
    };
  }, [stream]);

  useEffect(() => () => {
    if (stream) {
      stream.getTracks().forEach((track) => track.stop());
    }
  }, [stream]);

  const beginCapture = async () => {
    if (stream || busy) {
      return;
    }
    const nextStream = await navigator.mediaDevices.getUserMedia({
      video: { width: { ideal: 960 }, height: { ideal: 540 }, facingMode: 'user' }
    });
    setStream(nextStream);
    setCapturedImage('');
    return nextStream;
  };

  const takePhoto = (activeStream = stream) => {
    if (!activeStream || !videoRef.current || !canvasRef.current) {
      return '';
    }
    const video = videoRef.current;
    const canvas = canvasRef.current;
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const context = canvas.getContext('2d');
    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    const image = canvas.toDataURL('image/jpeg', 0.9);
    activeStream.getTracks().forEach((track) => track.stop());
    setStream(null);
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCapturedImage(image);
    return image;
  };

  const clearPhoto = () => {
    setCapturedImage('');
  };

  const captureButtonLabel = capturedImage ? 'Retake Photo' : 'Capture Photo';

  const onCaptureClick = async () => {
    if (busy) {
      return '';
    }

    setBusy(true);
    clearPhoto();

    try {
      const nextStream = await beginCapture();
      await new Promise((resolve) => window.setTimeout(resolve, 150));
      await waitForVideoReady(videoRef.current);
      return takePhoto(nextStream);
    } finally {
      setBusy(false);
    }
  };

  const hasPreview = Boolean(stream) || Boolean(capturedImage);

  const cameraElement = (
    <div className={cx('camera-box', previewHeight <= 220 && 'camera-box-compact')}>
      {stream && <video ref={videoRef} className="camera-video" autoPlay playsInline muted />}
      {!stream && capturedImage && <img src={capturedImage} alt="Captured face" className="camera-photo" />}
      {!hasPreview && <div className="camera-empty" />}
      <canvas ref={canvasRef} hidden />
    </div>
  );

  return {
    stream,
    busy,
    capturedImage,
    cameraElement,
    captureButtonLabel,
    onCaptureClick,
    clearPhoto
  };
}

export function PageShell({ kicker, title, subtitle, children }) {
  return (
    <div className="page-shell">
      <section className="hero hero-tight">
        <div className="hero-copy">
          <p className="hero-kicker">{kicker}</p>
          <h1>{title}</h1>
          <p className="hero-lead">{subtitle}</p>
        </div>
      </section>
      {children}
    </div>
  );
}

export function StatusList({ items, emptyText }) {
  if (!items.length) {
    return <div className="surface-card"><strong>Nothing yet</strong><p>{emptyText}</p></div>;
  }

  return (
    <div className="list">
      {items.map((item) => (
        <div className="log-entry" key={item.id}>
          <strong>{item.title}</strong>
          <span>{item.message}</span>
        </div>
      ))}
    </div>
  );
}
