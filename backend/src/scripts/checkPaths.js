const fs = require("fs");
const path = require("path");

const backendRoot = path.resolve(__dirname, "../..");
const sourceRoots = [path.join(backendRoot, "src"), path.join(backendRoot, "tests")];
const importPattern = /(?:require\s*\(\s*|from\s*|import\s*\(\s*)["'](\.{1,2}\/[^"']+)["']/g;
const extensions = ["", ".js", ".cjs", ".mjs", ".json", path.join("index.js")];
const errors = [];

const walk = (directory) => {
  if (!fs.existsSync(directory)) return [];
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const fullPath = path.join(directory, entry.name);
    return entry.isDirectory() ? walk(fullPath) : [fullPath];
  });
};

for (const sourceRoot of sourceRoots) {
  for (const filePath of walk(sourceRoot).filter((file) => file.endsWith(".js"))) {
    const source = fs.readFileSync(filePath, "utf8");
    importPattern.lastIndex = 0;
    let match;
    while ((match = importPattern.exec(source))) {
      const targetBase = path.resolve(path.dirname(filePath), match[1]);
      const candidates = extensions.map((extension) =>
        extension === path.join("index.js")
          ? path.join(targetBase, extension)
          : `${targetBase}${extension}`,
      );
      if (!candidates.some((candidate) => fs.existsSync(candidate))) {
        const relativeFile = path.relative(backendRoot, filePath);
        errors.push(`${relativeFile}: unresolved relative import ${match[1]}`);
      }
    }
  }
}

if (errors.length) {
  console.error(errors.join("\n"));
  process.exitCode = 1;
} else {
  console.log("Relative JavaScript imports resolve with matching path case.");
}
