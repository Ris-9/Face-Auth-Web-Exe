import React, { useState, useEffect } from 'react';
import { Camera, Users, Shield, Database, Eye, Settings, Activity, Home } from 'lucide-react';
import Dashboard from './components/Dashboard';
import Register from './components/Register';
import Authenticate from './components/Authenticate';
import Collections from './components/Collections';
import Surveillance from './components/Surveillance';
import Management from './components/Management';
import HomePage from './components/HomePage';
import Proctoring from './components/Proctoring';

const API_BASE_URL = 'http://localhost:5000/api';

function App() {
  const [currentPage, setCurrentPage] = useState('home');
  const [systemHealth, setSystemHealth] = useState(null);
  const [sidebarOpen, setSidebarOpen] = useState(true);

  useEffect(() => {
    checkHealth();
    const interval = setInterval(checkHealth, 30000);
    return () => clearInterval(interval);
  }, []);

  const checkHealth = async () => {
    try {
      const response = await fetch(`${API_BASE_URL}/health`);
      const data = await response.json();
      setSystemHealth(data);
    } catch (error) {
      setSystemHealth(null);
    }
  };

  const navigation = [
    { id: 'home', label: 'Home', icon: Home },
    { id: 'dashboard', label: 'Dashboard', icon: Activity },
    { id: 'register', label: 'Register User', icon: Camera },
    { id: 'authenticate', label: 'Authenticate', icon: Shield },
    { id: 'proctoring', label: 'Proctoring', icon: Shield },
    { id: 'collections', label: 'Collections', icon: Database },
    { id: 'surveillance', label: 'Surveillance', icon: Eye },
    { id: 'management', label: 'Management', icon: Users },
  ];

  const renderPage = () => {
    const props = { apiUrl: API_BASE_URL, systemHealth };
    
    switch (currentPage) {
      case 'home':
        return <HomePage {...props} />;
      case 'dashboard':
        return <Dashboard {...props} />;
      case 'register':
        return <Register {...props} />;
      case 'authenticate':
        return <Authenticate {...props} />;
      case 'proctoring':
        return <Proctoring {...props} />;
      case 'collections':
        return <Collections {...props} />;
      case 'surveillance':
        return <Surveillance {...props} />;
      case 'management':
        return <Management {...props} />;
      default:
        return <HomePage {...props} />;
    }
  };

  return (
    <div className="min-h-screen bg-zinc-50 flex">
      {/* Sidebar */}
      <aside className={`${sidebarOpen ? 'w-64' : 'w-20'} bg-white border-r border-zinc-200 transition-all duration-300 flex flex-col`}>
        {/* Header */}
        <div className="p-6 border-b border-zinc-200">
          <div className="flex items-center justify-between">
            {sidebarOpen && (
              <div>
                <h1 className="text-xl font-bold text-zinc-900 tracking-tight">FaceAuth</h1>
                <p className="text-xs text-zinc-500 mt-1">Authentication System</p>
              </div>
            )}
            <button
              onClick={() => setSidebarOpen(!sidebarOpen)}
              className="p-2 hover:bg-zinc-100 rounded-lg transition-colors"
            >
              <Settings className="w-4 h-4 text-zinc-600" />
            </button>
          </div>
        </div>

        {/* Navigation */}
        <nav className="flex-1 p-4 space-y-1">
          {navigation.map((item) => {
            const Icon = item.icon;
            const isActive = currentPage === item.id;
            
            return (
              <button
                key={item.id}
                onClick={() => setCurrentPage(item.id)}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg transition-all ${
                  isActive
                    ? 'bg-zinc-900 text-white'
                    : 'text-zinc-700 hover:bg-zinc-100'
                }`}
              >
                <Icon className="w-5 h-5 flex-shrink-0" />
                {sidebarOpen && <span className="text-sm font-medium">{item.label}</span>}
              </button>
            );
          })}
        </nav>

        {/* Footer */}
        {sidebarOpen && (
          <div className="p-4 border-t border-zinc-200">
            
          </div>
        )}
      </aside>

      {/* Main Content */}
      <main className="flex-1 overflow-auto">
        {renderPage()}
      </main>
    </div>
  );
}

export default App;
