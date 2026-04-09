import React, { useState, useEffect } from 'react';
import { Search, Trash2, AlertCircle, Shield, Clock3 } from 'lucide-react';

const statusClasses = {
  active: 'bg-blue-100 text-blue-700',
  terminated: 'bg-red-100 text-red-700',
  completed_pass: 'bg-emerald-100 text-emerald-700'
};

const Management = ({ apiUrl }) => {
  const [users, setUsers] = useState([]);
  const [filteredUsers, setFilteredUsers] = useState([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [deleteConfirm, setDeleteConfirm] = useState(null);
  const [sessions, setSessions] = useState([]);

  useEffect(() => {
    fetchUsers();
    fetchSessions();
  }, []);

  useEffect(() => {
    if (searchQuery.trim() === '') {
      setFilteredUsers(users);
    } else {
      const query = searchQuery.toLowerCase();
      setFilteredUsers(
        users.filter(user => 
          user.username.toLowerCase().includes(query) ||
          user.id.toString().includes(query)
        )
      );
    }
  }, [searchQuery, users]);

  const fetchUsers = async () => {
    try {
      const response = await fetch(`${apiUrl}/users`);
      const data = await response.json();
      if (data.users) {
        setUsers(data.users);
        setFilteredUsers(data.users);
      }
    } catch (error) {
      console.error('Failed to fetch users:', error);
    }
  };

  const handleDelete = async (userId) => {
    try {
      const response = await fetch(`${apiUrl}/users/${userId}`, {
        method: 'DELETE'
      });

      if (response.ok) {
        fetchUsers();
        setDeleteConfirm(null);
      }
    } catch (error) {
      console.error('Failed to delete user:', error);
    }
  };

  const fetchSessions = async () => {
    try {
      const response = await fetch(`${apiUrl}/proctoring/sessions?limit=20`);
      const data = await response.json();
      if (data.sessions) {
        setSessions(data.sessions);
      }
    } catch (error) {
      console.error('Failed to fetch sessions:', error);
    }
  };

  return (
    <div className="p-8 max-w-6xl mx-auto">
      {/* Header */}
      <div className="mb-8">
        <h1 className="text-2xl font-bold text-zinc-900">User Management</h1>
        <p className="text-sm text-zinc-500 mt-1">View and manage registered users</p>
      </div>

      {/* Search */}
      <div className="bg-white rounded-xl border border-zinc-200 p-6 mb-6">
        <div className="relative">
          <Search className="absolute left-4 top-1/2 transform -translate-y-1/2 w-5 h-5 text-zinc-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search by username or ID..."
            className="w-full pl-12 pr-4 py-3 border border-zinc-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-zinc-900 focus:border-transparent"
          />
        </div>
        <div className="mt-4 flex items-center justify-between text-sm">
          <span className="text-zinc-600">
            Showing {filteredUsers.length} of {users.length} users
          </span>
          {searchQuery && (
            <button
              onClick={() => setSearchQuery('')}
              className="text-zinc-500 hover:text-zinc-700"
            >
              Clear search
            </button>
          )}
        </div>
      </div>

      {/* Users List */}
      <div className="bg-white rounded-xl border border-zinc-200 overflow-hidden">
        {filteredUsers.length > 0 ? (
          <div className="divide-y divide-zinc-200">
            {filteredUsers.map((user) => (
              <div
                key={user.id}
                className="p-6 hover:bg-zinc-50 transition-colors"
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-4 flex-1">
                    <div className="w-12 h-12 bg-zinc-100 rounded-full flex items-center justify-center flex-shrink-0">
                      <span className="text-lg font-semibold text-zinc-700">
                        {user.username.charAt(0).toUpperCase()}
                      </span>
                    </div>
                    
                    <div className="flex-1 min-w-0">
                      <h3 className="text-base font-semibold text-zinc-900 truncate">
                        {user.username}
                      </h3>
                      <div className="flex items-center gap-4 mt-1">
                        <p className="text-sm text-zinc-500">
                          ID: {user.id}
                        </p>
                        <p className="text-sm text-zinc-500">
                          Registered: {new Date(user.created_at).toLocaleDateString('en-US', {
                            year: 'numeric',
                            month: 'short',
                            day: 'numeric'
                          })}
                        </p>
                      </div>
                    </div>
                  </div>

                  <button
                    onClick={() => setDeleteConfirm(user.id)}
                    className="ml-4 p-2.5 text-red-600 hover:bg-red-50 rounded-lg transition-colors"
                  >
                    <Trash2 className="w-5 h-5" />
                  </button>
                </div>

                {/* Delete Confirmation */}
                {deleteConfirm === user.id && (
                  <div className="mt-4 p-4 bg-red-50 border border-red-200 rounded-lg">
                    <div className="flex items-start gap-3">
                      <AlertCircle className="w-5 h-5 text-red-600 flex-shrink-0 mt-0.5" />
                      <div className="flex-1">
                        <p className="text-sm font-medium text-red-900">
                          Confirm Deletion
                        </p>
                        <p className="text-sm text-red-700 mt-1">
                          Are you sure you want to delete user "{user.username}"? This action cannot be undone.
                        </p>
                        <div className="flex gap-3 mt-3">
                          <button
                            onClick={() => handleDelete(user.id)}
                            className="px-4 py-2 bg-red-600 text-white rounded-lg hover:bg-red-700 transition-colors text-sm font-medium"
                          >
                            Delete User
                          </button>
                          <button
                            onClick={() => setDeleteConfirm(null)}
                            className="px-4 py-2 bg-white border border-zinc-300 text-zinc-700 rounded-lg hover:bg-zinc-50 transition-colors text-sm font-medium"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        ) : (
          <div className="p-12 text-center">
            {searchQuery ? (
              <>
                <Search className="w-12 h-12 text-zinc-400 mx-auto mb-4" />
                <p className="text-zinc-500">No users found matching "{searchQuery}"</p>
                <button
                  onClick={() => setSearchQuery('')}
                  className="mt-4 text-sm text-zinc-600 hover:text-zinc-900"
                >
                  Clear search
                </button>
              </>
            ) : (
              <>
                <AlertCircle className="w-12 h-12 text-zinc-400 mx-auto mb-4" />
                <p className="text-zinc-500">No users registered yet</p>
                <p className="text-sm text-zinc-400 mt-1">Register your first user to get started</p>
              </>
            )}
          </div>
        )}
      </div>

      {/* Stats Footer */}
      {users.length > 0 && (
        <div className="mt-6 bg-zinc-50 rounded-xl border border-zinc-200 p-4">
          <div className="flex items-center justify-between text-sm">
            <span className="text-zinc-600">Total registered users</span>
            <span className="font-semibold text-zinc-900">{users.length}</span>
          </div>
        </div>
      )}

      <div className="mt-8">
        <div className="mb-4">
          <h2 className="text-xl font-bold text-zinc-900">Proctoring Sessions</h2>
          <p className="text-sm text-zinc-500 mt-1">Recent monitoring history cached by the current backend run</p>
        </div>

        <div className="bg-white rounded-xl border border-zinc-200 overflow-hidden">
          {sessions.length === 0 ? (
            <div className="p-12 text-center">
              <Shield className="w-12 h-12 text-zinc-400 mx-auto mb-4" />
              <p className="text-zinc-500">No proctoring sessions recorded yet</p>
            </div>
          ) : (
            <div className="divide-y divide-zinc-200">
              {sessions.map((session) => (
                <div key={session.session_id} className="p-6">
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <div className="flex items-center gap-3">
                        <h3 className="text-base font-semibold text-zinc-900">{session.username}</h3>
                        <span className={`px-2.5 py-1 rounded-full text-xs font-medium ${statusClasses[session.status] || 'bg-zinc-100 text-zinc-700'}`}>
                          {session.status.replace('_', ' ')}
                        </span>
                      </div>
                      <div className="flex items-center gap-4 mt-2 text-sm text-zinc-500">
                        <span>Session #{session.session_id}</span>
                        <span>Warnings: {session.warnings_count}/{session.max_warnings}</span>
                        <span>Interval: {session.check_interval_seconds}s</span>
                      </div>
                    </div>

                    <div className="text-right text-sm text-zinc-500">
                      <div className="flex items-center justify-end gap-2">
                        <Clock3 className="w-4 h-4" />
                        <span>{new Date(session.start_time).toLocaleString()}</span>
                      </div>
                      {session.end_time && (
                        <p className="mt-1">Ended: {new Date(session.end_time).toLocaleString()}</p>
                      )}
                    </div>
                  </div>

                  {session.termination_reason && (
                    <div className="mt-4 p-3 rounded-lg bg-red-50 text-sm text-red-700 border border-red-200">
                      Termination reason: {session.termination_reason.replace('_', ' ')}
                    </div>
                  )}

                  {session.event_log?.length > 0 && (
                    <div className="mt-4">
                      <p className="text-sm font-medium text-zinc-700 mb-2">Session Events</p>
                      <div className="space-y-2">
                        {session.event_log.slice(-4).reverse().map((event, index) => (
                          <div key={`${session.session_id}-${index}`} className="rounded-lg bg-zinc-50 border border-zinc-200 p-3">
                            <div className="flex items-center justify-between gap-3">
                              <p className="text-sm font-medium text-zinc-900">{event.message}</p>
                              <span className="text-xs text-zinc-500">{event.timestamp}</span>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default Management;
