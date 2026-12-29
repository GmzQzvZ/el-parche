const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
require("dotenv").config({ path: path.resolve(__dirname, "..", ".env") });

const root = path.resolve(__dirname, "..");
const port = Number(process.env.PORT || 3000);
const vercelConfig = JSON.parse(
  fs.readFileSync(path.join(root, "vercel.json"), "utf8")
);

function collectJavaScriptFiles(directory) {
  const files = [];
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectJavaScriptFiles(fullPath));
    } else if (entry.name.endsWith(".js")) {
      files.push(fullPath);
    }
  }
  return files;
}

const apiRoutes = collectJavaScriptFiles(path.join(root, "api")).map((filePath) => {
  const relative = path.relative(path.join(root, "api"), filePath)
    .replace(/\\/g, "/")
    .replace(/\.js$/, "");
  const parts = ["api", ...relative.split("/")];
  const params = [];
  const pattern = parts.map((part) => {
    const match = /^\[(.+)\]$/.exec(part);
    if (match) {
      params.push(match[1]);
      return ":";
    }
    return part;
  });
  return {
    filePath,
    parts: pattern,
    params
  };
});

function matchApiRoute(pathname) {
  const requestParts = pathname.replace(/^\/+|\/+$/g, "").split("/");
  for (const route of apiRoutes) {
    if (route.parts.length !== requestParts.length) continue;
    const query = {};
    let paramIndex = 0;
    let matches = true;
    for (let index = 0; index < route.parts.length; index += 1) {
      if (route.parts[index] === ":") {
        query[route.params[paramIndex]] = requestParts[index];
        paramIndex += 1;
      } else if (route.parts[index] !== requestParts[index]) {
        matches = false;
        break;
      }
    }
    if (matches) {
      return { handler: require(route.filePath), query };
    }
  }
  return null;
}

const mimeTypes = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
};

async function handleApi(request, response) {
    const url = new URL(request.url, "http://localhost");
    const match = matchApiRoute(url.pathname);
    if (!match) {
      response.writeHead(404, { "Content-Type": "application/json; charset=utf-8" });
      response.end(JSON.stringify({ error: "Ruta API no encontrada." }));
      return;
    }

    const chunks = [];
    for await (const chunk of request) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
    let body;
    if (chunks.length) {
      try {
        body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      } catch {
        response.writeHead(400, { "Content-Type": "application/json; charset=utf-8" });
        response.end(JSON.stringify({ error: "JSON no válido." }));
        return;
      }
    }

    request.body = body;
    request.query = {
      ...Object.fromEntries(url.searchParams),
      ...match.query
    };

    try {
      await match.handler(request, response);
    } catch (error) {
      console.error("API local:", error?.code || error?.name || "Unknown");
      if (!response.writableEnded) {
        response.writeHead(500, { "Content-Type": "application/json; charset=utf-8" });
        response.end(JSON.stringify({ error: "No se pudo completar la solicitud." }));
      }
    }
}

function resolveRequest(requestUrl) {
  const pathname = decodeURIComponent(new URL(requestUrl, "http://localhost").pathname);
  const route = (vercelConfig.routes || []).find((item) => {
    if (!item.src || !item.dest) return false;
    try {
      return new RegExp(`^(?:${item.src})$`).test(pathname);
    } catch {
      return false;
    }
  });
  const rewrite = (vercelConfig.rewrites || []).find((item) => item.source === pathname);
  const destination = route?.dest || rewrite?.destination;
  const relativePath = destination
    ? destination.split("?", 1)[0].replace(/^\/+/, "")
    : pathname.replace(/^\/+/, "");
  let resolved = path.resolve(root, relativePath);
  if (resolved !== root && !resolved.startsWith(`${root}${path.sep}`)) {
    return null;
  }
  if (fs.existsSync(resolved) && fs.statSync(resolved).isDirectory()) {
    resolved = path.join(resolved, "index.html");
  } else if (!path.extname(resolved) && !fs.existsSync(resolved) && fs.existsSync(`${resolved}.html`)) {
    resolved = `${resolved}.html`;
  }
  return resolved;
}

const server = http.createServer((request, response) => {
  const url = new URL(request.url, "http://localhost");
  const pathname = url.pathname;
  if (pathname.startsWith("/api/")) {
    handleApi(request, response);
    return;
  }
  if (vercelConfig.cleanUrls && pathname.endsWith(".html")) {
    response.writeHead(308, { Location: `${pathname.slice(0, -5)}${url.search}` });
    response.end();
    return;
  }
  const filePath = resolveRequest(request.url);
  if (!filePath) {
    response.writeHead(403);
    response.end("Acceso denegado.");
    return;
  }

  fs.stat(filePath, (statError, stats) => {
    if (statError || !stats.isFile()) {
      response.writeHead(404);
      response.end("Archivo no encontrado.");
      return;
    }

    response.writeHead(200, {
      "Content-Type": mimeTypes[path.extname(filePath).toLowerCase()] || "application/octet-stream",
      "Cache-Control": "no-cache"
    });
    fs.createReadStream(filePath).pipe(response);
  });
});

server.listen(port, "0.0.0.0", () => {
  console.log(`El Parche RP disponible en http://localhost:${port}`);
});
