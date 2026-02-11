import React, { useState, useEffect } from 'react';
import { Users, Database, Activity, TrendingUp } from 'lucide-react';

const Dashboard = ({ apiUrl }) => {
  const [stats, setStats] = useState({
    users: 0,
    collections: 0,
    status: 'offline'
  });
  const [recentUsers, setRecentUsers] = useState([]);

  useEffect(() => {
    fetchDashboardData();
  }, []);

  const fetchDashboardData = async () => {
    try {
      const [healthRes, usersRes, collectionsRes] = await Promise.all([
        fetch(`${apiUrl}/health`),
        fetch(`${apiUrl}/users`),
        fetch(`${apiUrl}/collections`)
      ]);

      const health = await healthRes.json();
      const users = await usersRes.json();
      const collections = await collectionsRes.json();

      setStats({
        users: health.users_registered || 0,
        collections: collections.collections?.length || 0,
        status: 'online'
      });

      if (users.users) {
        setRecentUsers(users.users.slice(0, 5));
      }
    } catch (error) {
      console.error('Failed to fetch dashboard data:', error);
    }
  };

  const StatCard = ({ icon: Icon, label, value, trend }) => (
    <div className="bg-white rounded-xl border border-zinc-200 p-6 hover:border-zinc-300 transition-colors">
      <div className="flex items-start justify-between">
        <div>
          <p className="text-sm text-zinc-500 font-medium">{label}</p>
          <p className="text-3xl font-bold text-zinc-900 mt-2">{value}</p>
          {trend && (
            <div className="flex items-center gap-1 mt-2">
              <TrendingUp className="w-3 h-3 text-emerald-600" />
              <span className="text-xs text-emerald-600 font-medium">{trend}</span>
            </div>
          )}
        </div>
        <div className="p-3 bg-zinc-100 rounded-lg">
          <Icon className="w-5 h-5 text-zinc-700" />
        </div>
      </div>
    </div>
  );

  return (
    <div className="p-8">
      {/* Header */}
      <div className="mb-8">
        <h1 className="text-2xl font-bold text-zinc-900">System Overview</h1>
        <p className="text-sm text-zinc-500 mt-1">Monitor your authentication system</p>
      </div>

      {/* Stats Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-8">
        <StatCard
          icon={Users}
          label="Registered Users"
          value={stats.users}
        />
        <StatCard
          icon={Database}
          label="Collections"
          value={stats.collections}
        />

      </div>

      {/* Recent Users */}
      <div className="bg-white rounded-xl border border-zinc-200">
        <div className="px-6 py-4 border-b border-zinc-200">
          <h2 className="text-lg font-semibold text-zinc-900">Registrations</h2>
        </div>
        <div className="divide-y divide-zinc-200">
          {recentUsers.length > 0 ? (
            recentUsers.map((user) => (
              <div key={user.id} className="px-6 py-4 flex items-center justify-between hover:bg-zinc-50 transition-colors">
                <div className="flex items-center gap-4">
                  <div className="w-10 h-10 bg-zinc-100 rounded-full flex items-center justify-center">
                    <span className="text-sm font-medium text-zinc-700">
                      {user.username.charAt(0).toUpperCase()}
                    </span>
                  </div>
                  <div>
                    <p className="text-sm font-medium text-zinc-900">{user.username}</p>
                    <p className="text-xs text-zinc-500">ID: {user.id}</p>
                  </div>
                </div>
                <div className="text-right">
                  <p className="text-xs text-zinc-500">
                    {new Date(user.created_at).toLocaleDateString()}
                  </p>
                </div>
              </div>
            ))
          ) : (
            <div className="px-6 py-8 text-center text-zinc-500">
              No users registered yet
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default Dashboard;