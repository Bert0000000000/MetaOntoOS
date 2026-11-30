const fs = await import('node:fs');
let s = fs.readFileSync('probe8f.mjs','utf8');
s = s.replace("const cap = step(out.app, 'capability', await call('/application-api/capability', { method: 'POST', body: { ...selection, appId } }), { executable: (await Promise.resolve()).value });\nout.app.capability = cap.body;", "const cap = step(out.app, 'capability', await call('/application-api/capability', { method: 'POST', body: { ...selection, appId } }));\nout.app.capability = cap.body;");
fs.writeFileSync('probe8f.mjs', s);
