import React, { useState, useEffect, useRef } from 'react';
import {
  Camera,
  Search,
  Loader,
  CheckCircle,
  AlertCircle,
  Video,
  VideoOff,
  Play,
  Pause
} from 'lucide-react';

const Surveillance = ({ apiUrl }) => {
  const [collections, setCollections] = useState([]);
  const [selectedCollection, setSelectedCollection] = useState('');
  const [threshold, setThreshold] = useState(0.78);
  const [isStreaming, setIsStreaming] = useState(false);
  const [isScanning, setIsScanning] = useState(false);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState(null);
  const [frameCount, setFrameCount] = useState(0);

  // ✅ LOAD LOGS FROM LOCALSTORAGE ON MOUNT
  const [logs, setLogs] = useState(() => {
    try {
      const saved = localStorage.getItem('surveillanceLogs');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });
  const [showLogs, setShowLogs] = useState(false);

  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const streamRef = useRef(null);
  const scanIntervalRef = useRef(null);

  // ✅ SAVE LOGS TO LOCALSTORAGE WHENEVER THEY CHANGE
  useEffect(() => {
    try {
      localStorage.setItem('surveillanceLogs', JSON.stringify(logs));
    } catch (error) {
      console.error('Failed to save logs to localStorage:', error);
    }
  }, [logs]);

  useEffect(() => {
    fetchCollections();
    return () => {
      stopCamera();
      stopScanning();
    };
  }, []);

  const fetchCollections = async () => {
    try {
      const response = await fetch(`${apiUrl}/collections`);
      const data = await response.json();
      if (data.collections) setCollections(data.collections);
    } catch (error) {
      console.error('Failed to fetch collections:', error);
    }
  };

  const startCamera = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: 'enviornment' }
      });

      videoRef.current.srcObject = stream;
      streamRef.current = stream;

      videoRef.current.onloadedmetadata = () => {
        videoRef.current.play();
        setIsStreaming(true);
      };
    } catch (error) {
      alert('Camera access denied.');
    }
  };

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(track => track.stop());
      videoRef.current.srcObject = null;
      streamRef.current = null;
      setIsStreaming(false);
    }
  };

  const captureFrame = () => {
    if (
      videoRef.current &&
      canvasRef.current &&
      videoRef.current.readyState === videoRef.current.HAVE_ENOUGH_DATA
    ) {
      const video = videoRef.current;
      const canvas = canvasRef.current;
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(video, 0, 0);
      return canvas.toDataURL('image/jpeg', 0.8);
    }
    return null;
  };

  const performScan = async () => {
    if (!isStreaming || !selectedCollection || loading) return;

    const frame = captureFrame();
    if (!frame) return;

    setLoading(true);
    setFrameCount(prev => prev + 1);

    try {
      const response = await fetch(`${apiUrl}/surveillance/match`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          image: frame,
          collection_id: parseInt(selectedCollection),
          threshold
        })
      });

      const data = await response.json();
      setResult(data);

      // ✅ SAVE LOGS (automatically persisted via useEffect)
      if (data.faces && data.faces.length > 0) {
        const timestamp = new Date().toLocaleString();

        const newLogs = data.faces.map(face => ({
          time: timestamp,
          username: face.matched ? face.username : 'Unknown',
          user_id: face.matched ? face.user_id : '-',
          similarity: face.similarity,
          probability: face.probability || null
        }));

        setLogs(prev => [...newLogs, ...prev]);
      }
    } catch (error) {
      console.error('Scan failed:', error);
    } finally {
      setLoading(false);
    }
  };

  const startScanning = () => {
    if (!selectedCollection || !isStreaming) return;

    setIsScanning(true);
    setFrameCount(0);
    performScan();

    scanIntervalRef.current = setInterval(() => {
      performScan();
    }, 2000);
  };

  const stopScanning = () => {
    setIsScanning(false);
    if (scanIntervalRef.current) {
      clearInterval(scanIntervalRef.current);
      scanIntervalRef.current = null;
    }
  };

  const toggleCamera = async () => {
    if (isStreaming) {
      stopScanning();
      stopCamera();
    } else {
      await startCamera();
    }
  };

  const toggleScanning = () => {
    isScanning ? stopScanning() : startScanning();
  };

  // ✅ DOWNLOAD CSV
  const downloadLogs = () => {
    if (!logs.length) return;

    const headers = ['Time', 'Username', 'User ID', 'Similarity', 'Confidence'];
    const rows = logs.map(log => [
      log.time,
      log.username,
      log.user_id,
      (log.similarity * 100).toFixed(1) + '%',
      log.probability ? (log.probability * 100).toFixed(1) + '%' : 'N/A'
    ]);

    const csv =
      'data:text/csv;charset=utf-8,' +
      [headers, ...rows].map(e => e.join(',')).join('\n');

    const link = document.createElement('a');
    link.href = encodeURI(csv);
    link.download = `surveillance_logs_${Date.now()}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  return (
    <div className="h-screen overflow-hidden bg-zinc-50">
      <div className="h-full flex flex-col">
        {/* HEADER */}
        <div className="bg-white border-b px-8 py-4 flex justify-between items-center">
          <div>
            <h1 className="text-2xl font-bold">Surveillance Mode</h1>
            <p className="text-sm text-zinc-500">Real-time detection</p>
          </div>

          <div className="flex items-center gap-3">
            <button
              onClick={() => setShowLogs(true)}
              className="px-4 py-2 bg-blue-600 text-white rounded-lg text-sm hover:bg-blue-700"
            >
              View Logs ({logs.length})
            </button>

            {isScanning && (
              <div className="px-4 py-2 bg-red-50 border border-red-200 rounded-lg text-sm">
                Live Scanning ({frameCount})
              </div>
            )}
          </div>
        </div>

        {/* MAIN CONTENT */}
        <div className="flex-1 flex gap-6 p-6 overflow-hidden">
          {/* LEFT PANEL - Video Feed */}
          <div className="flex-1 flex flex-col gap-4">
            <div className="bg-white rounded-lg shadow-sm border overflow-hidden flex-1 flex flex-col">
              <div className="relative flex-1 bg-black">
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  muted
  className="w-full h-full object-cover transform scale-x-[-1]"
                />
                <canvas ref={canvasRef} className="hidden" />

                {!isStreaming && (
                  <div className="absolute inset-0 flex items-center justify-center">
                    <div className="text-center text-white">
                      <Camera className="w-16 h-16 mx-auto mb-4 opacity-50" />
                      <p className="text-lg">Camera Off</p>
                    </div>
                  </div>
                )}

                {loading && (
                  <div className="absolute top-4 right-4 bg-blue-600 text-white px-3 py-2 rounded-lg flex items-center gap-2">
                    <Loader className="w-4 h-4 animate-spin" />
                    <span className="text-sm">Scanning...</span>
                  </div>
                )}
              </div>

              {/* Video Controls */}
              <div className="p-4 bg-zinc-50 border-t flex gap-3">
                <button
                  onClick={toggleCamera}
                  className={`flex-1 py-3 rounded-lg font-medium flex items-center justify-center gap-2 ${
                    isStreaming
                      ? 'bg-red-600 hover:bg-red-700 text-white'
                      : 'bg-blue-600 hover:bg-blue-700 text-white'
                  }`}
                >
                  {isStreaming ? (
                    <>
                      <VideoOff className="w-5 h-5" />
                      Stop Camera
                    </>
                  ) : (
                    <>
                      <Video className="w-5 h-5" />
                      Start Camera
                    </>
                  )}
                </button>

                <button
                  onClick={toggleScanning}
                  disabled={!isStreaming || !selectedCollection}
                  className={`flex-1 py-3 rounded-lg font-medium flex items-center justify-center gap-2 ${
                    isScanning
                      ? 'bg-orange-600 hover:bg-orange-700 text-white'
                      : 'bg-emerald-600 hover:bg-emerald-700 text-white disabled:bg-zinc-300 disabled:cursor-not-allowed'
                  }`}
                >
                  {isScanning ? (
                    <>
                      <Pause className="w-5 h-5" />
                      Stop Scanning
                    </>
                  ) : (
                    <>
                      <Play className="w-5 h-5" />
                      Start Scanning
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>

          {/* RIGHT PANEL - Controls & Results */}
          <div className="w-96 flex flex-col gap-4">
            {/* Settings Panel */}
            <div className="bg-white rounded-lg shadow-sm border p-6">
              <h2 className="text-lg font-bold mb-4 flex items-center gap-2">
                <Search className="w-5 h-5" />
                Detection Settings
              </h2>

              <div className="space-y-4">
                <div>
                  <label className="block text-sm font-medium text-zinc-700 mb-2">
                    Collection
                  </label>
                  <select
                    value={selectedCollection}
                    onChange={e => setSelectedCollection(e.target.value)}
                    className="w-full px-3 py-2 border rounded-lg focus:ring-2 focus:ring-blue-500"
                    disabled={isScanning}
                  >
                    <option value="">Select Collection</option>
                    {collections.map(col => (
                      <option key={col.id} value={col.id}>
                        {col.name} ({col.user_count} users)
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-sm font-medium text-zinc-700 mb-2">
                    Similarity Threshold: {(threshold * 100).toFixed(0)}%
                  </label>
                  <input
                    type="range"
                    min="0.5"
                    max="0.95"
                    step="0.01"
                    value={threshold}
                    onChange={e => setThreshold(parseFloat(e.target.value))}
                    className="w-full"
                    disabled={isScanning}
                  />
                  <div className="flex justify-between text-xs text-zinc-500 mt-1">
                    <span>More Matches</span>
                    <span>More Accurate</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Results Panel */}
            <div className="bg-white rounded-lg shadow-sm border p-6 flex-1 overflow-auto">
              <h2 className="text-lg font-bold mb-4">Detection Results</h2>

              {!result && (
                <div className="text-center text-zinc-500 py-8">
                  <AlertCircle className="w-12 h-12 mx-auto mb-2 opacity-50" />
                  <p>No scans performed yet</p>
                </div>
              )}

              {result && result.faces && result.faces.length === 0 && (
                <div className="text-center text-zinc-500 py-8">
                  <AlertCircle className="w-12 h-12 mx-auto mb-2 opacity-50" />
                  <p>No faces detected</p>
                </div>
              )}

              {result && result.faces && result.faces.length > 0 && (
                <div className="space-y-3">
                  {result.faces.map((face, idx) => (
                    <div
                      key={idx}
                      className={`p-4 rounded-lg border-2 ${
                        face.matched
                          ? 'bg-emerald-50 border-emerald-200'
                          : 'bg-amber-50 border-amber-200'
                      }`}
                    >
                      <div className="flex items-start gap-3">
                        {face.matched ? (
                          <CheckCircle className="w-5 h-5 text-emerald-600 mt-0.5" />
                        ) : (
                          <AlertCircle className="w-5 h-5 text-amber-600 mt-0.5" />
                        )}
                        <div className="flex-1">
                          <div className="font-bold text-zinc-900">
                            {face.matched ? face.username : 'Unknown Person'}
                          </div>
                          {face.matched && (
                            <div className="text-sm text-zinc-600">
                              ID: {face.user_id}
                            </div>
                          )}
                          <div className="text-sm text-zinc-600 mt-1">
                            Similarity: {(face.similarity * 100).toFixed(1)}%
                          </div>
                          {face.probability && (
                            <div className="text-sm text-zinc-600">
                              Confidence: {(face.probability * 100).toFixed(1)}%
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Logs Modal */}
        {showLogs && (
          <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
            <div className="bg-white w-[900px] max-h-[80vh] rounded-lg shadow-xl flex flex-col">
              <div className="flex justify-between items-center p-4 border-b">
                <h2 className="text-lg font-bold">Surveillance Logs</h2>
                <button
                  onClick={() => setShowLogs(false)}
                  className="px-4 py-2 bg-zinc-200 hover:bg-zinc-300 rounded-lg text-sm"
                >
                  Close
                </button>
              </div>

              <div className="flex-1 overflow-auto p-4">
                {logs.length === 0 ? (
                  <p className="text-center text-zinc-500 py-8">No logs yet</p>
                ) : (
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b">
                        <th className="text-left py-2 px-2">Time</th>
                        <th className="text-left py-2 px-2">Name</th>
                        <th className="text-center py-2 px-2">User ID</th>
                        <th className="text-center py-2 px-2">Similarity</th>
                        <th className="text-center py-2 px-2">Confidence</th>
                      </tr>
                    </thead>
                    <tbody>
                      {logs.map((log, i) => (
                        <tr key={i} className="border-b hover:bg-zinc-50">
                          <td className="py-2 px-2">{log.time}</td>
                          <td className="py-2 px-2 font-medium">{log.username}</td>
                          <td className="py-2 px-2 text-center">{log.user_id}</td>
                          <td className="py-2 px-2 text-center">
                            {(log.similarity * 100).toFixed(1)}%
                          </td>
                          <td className="py-2 px-2 text-center">
                            {log.probability
                              ? (log.probability * 100).toFixed(1) + '%'
                              : 'N/A'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>

              <div className="p-4 border-t flex justify-between">
                <button
                  onClick={() => setLogs([])}
                  className="px-4 py-2 bg-red-600 text-white rounded-lg hover:bg-red-700"
                >
                  Clear Logs
                </button>
                <button
                  onClick={downloadLogs}
                  disabled={logs.length === 0}
                  className="px-4 py-2 bg-emerald-600 text-white rounded-lg hover:bg-emerald-700 disabled:bg-zinc-300 disabled:cursor-not-allowed"
                >
                  Download CSV
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default Surveillance;