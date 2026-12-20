let clients = [];

function registerClient(req, res) {
  // Set headers for Server-Sent Events (SSE)
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    'Connection': 'keep-alive',
    'X-Accel-Buffering': 'no' // disable buffering for NGINX/proxies
  });

  // Keep-alive heartbeat to prevent timeouts
  const heartbeatInterval = setInterval(() => {
    res.write(': heartbeat\n\n');
  }, 15000);

  // Add client response object to tracking array
  clients.push(res);

  // Handle client disconnection
  req.on('close', () => {
    clearInterval(heartbeatInterval);
    clients = clients.filter(c => c !== res);
  });
}

function broadcast(data) {
  const payload = `data: ${JSON.stringify(data)}\n\n`;
  clients.forEach(client => {
    try {
      client.write(payload);
    } catch (err) {
      // Ignore dead connection errors, they will clean up on close
    }
  });
}

module.exports = {
  registerClient,
  broadcast
};
