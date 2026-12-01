const { execFileSync } = require('node:child_process');

const roles = ['claritas-api', 'claritas-worker'];
function activePods(inventory) {
  return (inventory.items || []).filter(pod => roles.includes(pod.metadata?.labels?.app)
    && !pod.metadata.deletionTimestamp && pod.status?.phase === 'Running'
    && pod.status.conditions?.some(condition => condition.type === 'Ready' && condition.status === 'True'));
}

async function verifyEgress({ expected, readPods, readAddress, wait, attempts = 12 }) {
  for (let attempt = 0; attempt < attempts; attempt++) {
    let pods;
    try { pods = activePods(await readPods()); }
    catch { pods = []; }
    if (roles.every(role => pods.some(pod => pod.metadata.labels.app === role))) {
      for (const pod of pods) {
        const actual = await readAddress(pod);
        if (actual !== expected) throw new Error(`${pod.metadata.name} used ${actual || 'an unknown address'}; expected reserved egress ${expected}.`);
      }
      return pods.map(pod => pod.metadata.name);
    }
    if (attempt + 1 < attempts) await wait();
  }
  throw new Error('Ready API and worker pods were not both available for egress verification.');
}

module.exports = { activePods, verifyEgress };
if (require.main === module) {
  const [expected, namespace = 'claritas'] = process.argv.slice(2);
  if (require('node:net').isIP(expected || '') !== 4) throw new Error('A reserved IPv4 egress address is required.');
  const kube = args => execFileSync('kubectl', ['--request-timeout=20s', '-n', namespace, ...args], { encoding: 'utf8', timeout: 25000 });
  verifyEgress({ expected,
    readPods: () => JSON.parse(kube(['get', 'pods', '-l', 'app in (claritas-api,claritas-worker)', '-o', 'json'])),
    readAddress: async pod => {
      let actual = '';
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          actual = kube(['exec', pod.metadata.name, '-c', pod.metadata.labels.app, '--', 'node', '-e',
            'fetch("https://api.ipify.org",{signal:AbortSignal.timeout(10000)}).then(r=>{if(!r.ok)throw Error("IP lookup failed");return r.text()}).then(ip=>process.stdout.write(ip.trim()))']).trim();
        } catch { actual = ''; }
        if (actual) break;
      }
      return actual;
    },
    wait: () => { console.log('Waiting for ready API and worker pods during rollout…'); return new Promise(resolve => setTimeout(resolve, 5000)); },
  }).then(pods => console.log(`Verified reserved egress ${expected} for ${pods.join(', ')}.`))
    .catch(error => { console.error(error.message); process.exitCode = 1; });
}
