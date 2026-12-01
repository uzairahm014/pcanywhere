export default function handler(_request, response) {
  response.setHeader('Cache-Control', 'public, max-age=300');
  response.status(200).json({
    product: 'PC Anywhere',
    client: 'Progressive Web App',
    host: 'Windows user-session agent',
    transport: 'WebRTC media with a private Tailscale Serve signaling path',
    cloudRelay: false,
    hostRequired: true,
  });
}
