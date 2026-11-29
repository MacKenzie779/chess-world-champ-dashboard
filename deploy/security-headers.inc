# Included in every location: nginx drops server-level add_header lines in locations that add their own.
add_header X-Content-Type-Options "nosniff" always;
add_header Referrer-Policy "strict-origin-when-cross-origin" always;
add_header Permissions-Policy "camera=(), microphone=(), geolocation=(), payment=()" always;
add_header Cross-Origin-Opener-Policy "same-origin" always;
# The app only talks to Lichess (broadcast, masters explorer, tablebase, player photos) and Google Fonts.
# 'wasm-unsafe-eval' lets the browser compile the Stockfish WebAssembly; no JS eval is allowed.
add_header Content-Security-Policy "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; connect-src 'self' https://lichess.org https://explorer.lichess.ovh https://tablebase.lichess.ovh; img-src 'self' data: https://image.lichess.org; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; object-src 'none'; base-uri 'self'; form-action 'none'; frame-ancestors 'none'" always;
