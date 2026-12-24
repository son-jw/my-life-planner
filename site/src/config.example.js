// Copy to config.js for local use. The local file is ignored by Git.
// Only a public Supabase URL and publishable key belong in browser configuration.
export const config = Object.freeze({ supabaseUrl: '', supabaseKey: '', accountDeletionEnabled: false, googleOnly: true, privateGoogleOnly: false,
  authProviders: ['google'], accountLinkingEnabled: false });
