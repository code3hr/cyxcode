/**
 * Python/pip Error Patterns
 * 
 * Ported from CyxMake error_patterns.c
 */

import type { Pattern } from "../../../types"

/** Import names that differ from the package. Installing the import name fails, or gets a stranger's package. */
const packages = {
  yaml: "PyYAML",
  cv2: "opencv-python",
  PIL: "Pillow",
  sklearn: "scikit-learn",
  skimage: "scikit-image",
  bs4: "beautifulsoup4",
  dotenv: "python-dotenv",
  dateutil: "python-dateutil",
  jwt: "PyJWT",
  serial: "pyserial",
  git: "GitPython",
  docx: "python-docx",
  MySQLdb: "mysqlclient",
}

export const pythonPatterns: Pattern[] = [
  ...Object.entries(packages).map(([name, pkg]) => ({
    id: `python-package-${name}`,
    regex: new RegExp(`ModuleNotFoundError: No module named ['"]${name}['".]`),
    category: "python",
    description: `Python package ${pkg} not installed`,
    fixes: [{ id: "pip-install", command: `pip install ${pkg}`, description: `Install ${pkg}, which provides ${name}`, priority: 1 }],
  })),
  // MODULE NOT FOUND
  {
    id: "python-module-not-found",
    regex: /ModuleNotFoundError: No module named ['"](?!(?:src|app|lib|main|utils|config|tests?)['"])(\w+)['"]/,
    category: "python",
    description: "Python module not found",
    extractors: { module: 0 },
    fixes: [
      { id: "pip-install", command: "pip install $1", description: "Install with pip", priority: 1 },
      { id: "pip3-install", command: "pip3 install $1", description: "Install with pip3", priority: 2 },
      { id: "pipx-install", command: "pipx install $1", description: "Install with pipx (for CLI tools)", priority: 3 },
    ],
  },

  // IMPORT ERROR
  {
    id: "python-import-error",
    regex: /ImportError: cannot import name ['"]\w+['"] from ['"](\w+)[\w.]*['"] \([^)]*(?:site|dist)-packages/,
    category: "python",
    description: "Python import error",
    fixes: [
      { id: "pip-upgrade", command: "pip install --upgrade $1", description: "Upgrade the package", priority: 1 },
      { id: "pip-reinstall", command: "pip uninstall $1 -y && pip install $1", description: "Reinstall package", priority: 2 },
    ],
  },

  // PIP PERMISSION ERROR
  {
    id: "pip-permission-error",
    regex: /Could not install packages due to.*PermissionError|pip.*Permission denied/i,
    category: "python",
    description: "pip permission denied",
    fixes: [
      { id: "pip-user", instructions: "Add --user to the pip command", description: "Install for your user only", priority: 1 },
      { id: "use-venv", command: "python -m venv venv && source venv/bin/activate", description: "Use a virtual environment", priority: 2 },
    ],
  },

  // VENV NOT FOUND
  {
    id: "python-venv-not-found",
    regex: /No module named venv|ensurepip is not available/i,
    category: "python",
    description: "Python venv module not available",
    fixes: [
      { id: "apt-venv", command: "sudo apt install python3-venv", description: "Install python3-venv (Debian/Ubuntu)", priority: 1 },
    ],
  },

  // PYTHON VERSION ERROR
  {
    id: "python-version-error",
    regex: /Python (\d+\.\d+) or higher is required|requires python_requires/i,
    category: "python",
    description: "Python version incompatible",
    fixes: [
      { id: "pyenv-install", instructions: "Use pyenv to install required Python version", description: "Install with pyenv", priority: 1 },
      { id: "check-python", command: "python3 --version", description: "Check current Python version", priority: 2 },
    ],
  },

  // ENCODING ERROR
  {
    id: "python-encoding-error",
    regex: /UnicodeDecodeError|'charmap' codec can't decode/i,
    category: "python",
    hint: true,
    description: "Python encoding error",
    fixes: [
      { id: "set-utf8", instructions: "Add encoding='utf-8' to open() calls", description: "Specify UTF-8 encoding", priority: 1 },
      { id: "set-env", command: "export PYTHONIOENCODING=utf-8", description: "Set Python IO encoding", priority: 2 },
    ],
  },

  // REQUIREMENTS NOT FOUND
  {
    id: "pip-requirements-not-found",
    regex: /Could not open requirements file|No such file.*requirements\.txt/i,
    category: "python",
    description: "requirements.txt not found",
    fixes: [
      { id: "find-requirements", instructions: "Run pip from the folder that contains requirements.txt, or pass its path", description: "Use the right folder", priority: 1 },
    ],
  },

  // DEPENDENCY CONFLICT
  {
    id: "pip-dependency-conflict",
    regex: /ResolutionImpossible|package versions have conflicting dependencies/i,
    category: "python",
    description: "pip dependency conflict",
    fixes: [
      { id: "relax-pins", instructions: "Relax the version pins named in the message so that one set satisfies them all", description: "Relax version pins", priority: 1 },
      { id: "fresh-venv", instructions: "Install into a new virtual environment to rule out leftovers", description: "Use a fresh environment", priority: 2 },
    ],
  },
]
