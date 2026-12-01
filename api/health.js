export default function handler(_request, response) {
  response.setHeader('Cache-Control', 'no-store');
  response.status(200).json({ status: 'ok', service: 'pc-anywhere-control-plane', time: new Date().toISOString() });
}
