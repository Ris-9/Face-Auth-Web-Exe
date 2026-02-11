import React, { useState, useEffect } from 'react';
import { Plus, Trash2, UserPlus, X } from 'lucide-react';

const Collections = ({ apiUrl }) => {
  const [collections, setCollections] = useState([]);
  const [users, setUsers] = useState([]);
  const [newCollectionName, setNewCollectionName] = useState('');
  const [expandedCollection, setExpandedCollection] = useState(null);
  const [members, setMembers] = useState({});
  const [selectedUser, setSelectedUser] = useState({});

  useEffect(() => {
    fetchCollections();
    fetchUsers();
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

  const fetchUsers = async () => {
    try {
      const response = await fetch(`${apiUrl}/users`);
      const data = await response.json();
      if (data.users) {
        setUsers(data.users);
      }
    } catch (error) {
      console.error('Failed to fetch users:', error);
    }
  };

  const fetchMembers = async (collectionId) => {
    try {
      const response = await fetch(`${apiUrl}/collections/${collectionId}/members`);
      const data = await response.json();
      if (data.members) {
        setMembers(prev => ({ ...prev, [collectionId]: data.members }));
      }
    } catch (error) {
      console.error('Failed to fetch members:', error);
    }
  };

  const createCollection = async () => {
    if (!newCollectionName.trim()) return;

    try {
      const response = await fetch(`${apiUrl}/collections`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: newCollectionName })
      });

      if (response.ok) {
        setNewCollectionName('');
        fetchCollections();
      }
    } catch (error) {
      console.error('Failed to create collection:', error);
    }
  };

  const deleteCollection = async (collectionId) => {
    if (!confirm('Are you sure you want to delete this collection?')) return;

    try {
      const response = await fetch(`${apiUrl}/collections/${collectionId}`, {
        method: 'DELETE'
      });

      if (response.ok) {
        fetchCollections();
        if (expandedCollection === collectionId) {
          setExpandedCollection(null);
        }
      }
    } catch (error) {
      console.error('Failed to delete collection:', error);
    }
  };

  const addMember = async (collectionId) => {
    const userId = selectedUser[collectionId];
    if (!userId) return;

    try {
      const response = await fetch(`${apiUrl}/collections/${collectionId}/members`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ user_id: userId })
      });

      if (response.ok) {
        fetchMembers(collectionId);
        setSelectedUser(prev => ({ ...prev, [collectionId]: '' }));
      }
    } catch (error) {
      console.error('Failed to add member:', error);
    }
  };

  const removeMember = async (collectionId, userId) => {
    try {
      const response = await fetch(`${apiUrl}/collections/${collectionId}/members/${userId}`, {
        method: 'DELETE'
      });

      if (response.ok) {
        fetchMembers(collectionId);
      }
    } catch (error) {
      console.error('Failed to remove member:', error);
    }
  };

  const toggleCollection = (collectionId) => {
    if (expandedCollection === collectionId) {
      setExpandedCollection(null);
    } else {
      setExpandedCollection(collectionId);
      fetchMembers(collectionId);
    }
  };

  return (
    <div className="p-8 max-w-6xl mx-auto">
      {/* Header */}
      <div className="mb-8">
        <h1 className="text-2xl font-bold text-zinc-900">Collections</h1>
        <p className="text-sm text-zinc-500 mt-1">Organize users into groups</p>
      </div>

      {/* Create Collection */}
      <div className="bg-white rounded-xl border border-zinc-200 p-6 mb-6">
        <h2 className="text-lg font-semibold text-zinc-900 mb-4">Create New Collection</h2>
        <div className="flex gap-3">
          <input
            type="text"
            value={newCollectionName}
            onChange={(e) => setNewCollectionName(e.target.value)}
            placeholder="Collection name (e.g., Security Team, VIP Access)"
            className="flex-1 px-4 py-2.5 border border-zinc-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-zinc-900 focus:border-transparent"
            onKeyPress={(e) => e.key === 'Enter' && createCollection()}
          />
          <button
            onClick={createCollection}
            className="px-6 py-2.5 bg-zinc-900 text-white rounded-lg hover:bg-zinc-800 transition-colors flex items-center gap-2"
          >
            <Plus className="w-4 h-4" />
            Create
          </button>
        </div>
      </div>

      {/* Collections List */}
      <div className="space-y-4">
        {collections.length > 0 ? (
          collections.map((collection) => (
            <div
              key={collection.id}
              className="bg-white rounded-xl border border-zinc-200 overflow-hidden"
            >
              {/* Collection Header */}
              <div
                onClick={() => toggleCollection(collection.id)}
                className="p-6 cursor-pointer hover:bg-zinc-50 transition-colors"
              >
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-lg font-semibold text-zinc-900">
                      {collection.name}
                    </h3>
                    <p className="text-sm text-zinc-500 mt-1">
                      ID: {collection.id} • Created {new Date(collection.created_at).toLocaleDateString()}
                    </p>
                  </div>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      deleteCollection(collection.id);
                    }}
                    className="p-2 text-red-600 hover:bg-red-50 rounded-lg transition-colors"
                  >
                    <Trash2 className="w-5 h-5" />
                  </button>
                </div>
              </div>

              {/* Collection Details (Expanded) */}
              {expandedCollection === collection.id && (
                <div className="border-t border-zinc-200 p-6 bg-zinc-50">
                  {/* Add Member */}
                  <div className="mb-6">
                    <label className="block text-sm font-medium text-zinc-700 mb-2">
                      Add Member
                    </label>
                    <div className="flex gap-3">
                      <select
                        value={selectedUser[collection.id] || ''}
                        onChange={(e) => setSelectedUser(prev => ({ ...prev, [collection.id]: e.target.value }))}
                        className="flex-1 px-4 py-2.5 border border-zinc-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-zinc-900 focus:border-transparent"
                      >
                        <option value="">Select a user...</option>
                        {users.map((user) => (
                          <option key={user.id} value={user.id}>
                            {user.username}
                          </option>
                        ))}
                      </select>
                      <button
                        onClick={() => addMember(collection.id)}
                        className="px-6 py-2.5 bg-zinc-900 text-white rounded-lg hover:bg-zinc-800 transition-colors flex items-center gap-2"
                      >
                        <UserPlus className="w-4 h-4" />
                        Add
                      </button>
                    </div>
                  </div>

                  {/* Members List */}
                  <div>
                    <h4 className="text-sm font-medium text-zinc-700 mb-3">
                      Members ({members[collection.id]?.length || 0})
                    </h4>
                    {members[collection.id] && members[collection.id].length > 0 ? (
                      <div className="space-y-2">
                        {members[collection.id].map((member) => (
                          <div
                            key={member.user_id}
                            className="flex items-center justify-between p-3 bg-white rounded-lg border border-zinc-200"
                          >
                            <div className="flex items-center gap-3">
                              <div className="w-8 h-8 bg-zinc-100 rounded-full flex items-center justify-center">
                                <span className="text-sm font-medium text-zinc-700">
                                  {member.username.charAt(0).toUpperCase()}
                                </span>
                              </div>
                              <span className="text-sm font-medium text-zinc-900">
                                {member.username}
                              </span>
                            </div>
                            <button
                              onClick={() => removeMember(collection.id, member.user_id)}
                              className="p-1.5 text-red-600 hover:bg-red-50 rounded transition-colors"
                            >
                              <X className="w-4 h-4" />
                            </button>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="text-sm text-zinc-500 text-center py-8">
                        No members yet. Add users to this collection.
                      </p>
                    )}
                  </div>
                </div>
              )}
            </div>
          ))
        ) : (
          <div className="bg-white rounded-xl border border-zinc-200 p-12 text-center">
            <p className="text-zinc-500">No collections created yet.</p>
            <p className="text-sm text-zinc-400 mt-1">Create your first collection above.</p>
          </div>
        )}
      </div>
    </div>
  );
};

export default Collections;