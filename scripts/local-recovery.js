// Keep tool diagnostics and credentials out of terminal output on startup errors.
import('./local-recovery-server.js').catch(e=>{
 console.error('Local recovery startup failed: '+(/^[a-z_]+$/.test(e.code||'')?e.code:'local_start_failed'));
 process.exitCode=1;
});
