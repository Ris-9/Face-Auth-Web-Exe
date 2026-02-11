import React, { useState, useEffect } from 'react';
import { Shield, Camera, Eye, Database, ArrowRight, CheckCircle, Lock, Zap } from 'lucide-react';

function HomePage({ apiUrl, systemHealth }) {
  const [collections, setCollections] = useState([]);

  useEffect(() => {
    fetchCollections();
  }, []);

  const fetchCollections = async () => {
    try {
      const response = await fetch(`${apiUrl}/collections`);
      const data = await response.json();
      if (data.collections) {
        setCollections(data.collections);
      }
    } catch (error) {
      console.error('Failed to fetch collections:', error);
    }
  };
  const features = [
    {
      icon: Shield,
      title: 'Advanced Security',
      description: 'Military-grade facial recognition with multi-factor authentication',
      color: 'emerald'
    },
    {
      icon: Zap,
      title: 'Real-time Processing',
      description: 'Lightning-fast authentication with sub-second response times',
      color: 'blue'
    },
    {
      icon: Lock,
      title: 'Liveness Detection',
      description: 'Anti-spoofing technology to prevent unauthorized access',
      color: 'purple'
    },
    {
      icon: Database,
      title: 'Secure Storage',
      description: 'Encrypted biometric data with enterprise-level protection',
      color: 'orange'
    }
  ];

  const stats = [
    { label: 'Users Registered', value: systemHealth?.users_registered || 0, color: 'zinc' },
    { label: 'Collections', value: collections.length || 0, color: 'zinc' },
  ];

  const quickActions = [
    { label: 'Register New User', page: 'register', icon: Camera },
    { label: 'Authenticate User', page: 'authenticate', icon: Shield },
    { label: 'View Collections', page: 'collections', icon: Database },
    { label: 'Surveillance Monitor', page: 'surveillance', icon: Eye }
  ];

  return (
    <div className="min-h-screen bg-zinc-50">
      {/* Hero Section */}
      <div className="bg-gradient-to-br from-zinc-900 via-zinc-800 to-zinc-900 text-white">
        <div className="max-w-7xl mx-auto px-8 py-16">
          <div className="flex items-center gap-3 mb-4">
            <Shield className="w-10 h-10" />
            <h1 className="text-4xl font-bold tracking-tight">FaceAuth System</h1>
          </div>
          <p className="text-xl text-zinc-300 max-w-2xl">
            Advanced facial recognition platform with liveness detection and real-time authentication
          </p>
          
          {/* System Stats */}
          <div className="grid grid-cols-1 md:grid-cols-4 gap-4 mt-8">
            {stats.map((stat, index) => (
              <div key={index} className="bg-white/10 backdrop-blur-sm rounded-lg p-4 border border-white/20">
                <div className="text-sm text-zinc-400 mb-1">{stat.label}</div>
                <div className={`text-2xl font-bold ${
                  stat.color === 'emerald' ? 'text-emerald-400' :
                  stat.color === 'red' ? 'text-red-400' :
                  stat.color === 'blue' ? 'text-blue-400' :
                  stat.color === 'purple' ? 'text-purple-400' :
                  'text-white'
                }`}>
                  {stat.value}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Main Content */}
      <div className="max-w-7xl mx-auto px-8 py-12">
        {/* Quick Actions */}
        <section className="mb-12">
          <h2 className="text-2xl font-bold text-zinc-900 mb-6">Quick Actions</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            {quickActions.map((action, index) => {
              const Icon = action.icon;
              return (
                <button
                  key={index}
                  className="bg-white border border-zinc-200 rounded-lg p-6 hover:border-zinc-900 hover:shadow-lg transition-all group text-left"
                >
                  <Icon className="w-8 h-8 text-zinc-700 mb-3 group-hover:text-zinc-900 transition-colors" />
                  <h3 className="font-semibold text-zinc-900 mb-1">{action.label}</h3>
                  <div className="flex items-center text-sm text-zinc-500 group-hover:text-zinc-700">
                    <span>Get started</span>
                    <ArrowRight className="w-4 h-4 ml-1 group-hover:translate-x-1 transition-transform" />
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* Features Section */}
     
      </div>
    </div>
  );
}

export default HomePage;