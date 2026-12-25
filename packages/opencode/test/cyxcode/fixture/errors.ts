/**
 * Realistic command failures and the diagnosis each should get.
 *
 * `id` is the pattern that must win and end the turn. `null` means the AI has to keep
 * working: either nothing matched or only a broad hint did.
 * `fix` is the first command suggested, or `null` when no complete command can be offered.
 */
export type Case = { cmd: string; out: string; id: string | null; fix?: string | null }

export const errors: Case[] = [
  // Node
  { cmd: "node app.js", out: "Error: Cannot find module 'express'\nRequire stack:\n- /app/app.js", id: "node-module-not-found", fix: "npm install express" },
  { cmd: "node app.js", out: "Error: Cannot find module 'lodash.merge'\nRequire stack:\n- /app/app.js", id: "node-module-not-found", fix: "npm install lodash.merge" },
  { cmd: "node app.js", out: "Error: Cannot find module '@scope/pkg/sub/file'", id: "node-module-not-found", fix: "npm install @scope/pkg" },
  { cmd: "node app.js", out: "Error: Cannot find module './config'\nRequire stack:\n- /app/app.js", id: null },
  { cmd: "node app.js", out: "Error: Cannot find module 'C:\\app\\server.js'", id: null },
  { cmd: "npx tsc --noEmit", out: "src/a.ts(1,20): error TS2307: Cannot find module 'express' or its corresponding type declarations.", id: "ts-cannot-find-module", fix: "npm install express" },
  { cmd: "npx tsc --noEmit", out: "src/a.ts(1,20): error TS2307: Cannot find module './missing' or its corresponding type declarations.", id: null },
  { cmd: "npx tsc --noEmit", out: "src/a.ts(1,20): error TS2307: Cannot find module '@/util/log' or its corresponding type declarations.", id: null },
  { cmd: "npm install", out: "npm ERR! code ERESOLVE\nnpm ERR! ERESOLVE unable to resolve dependency tree", id: "npm-peer-deps" },
  { cmd: "npm install", out: "npm error code ERESOLVE\nnpm error ERESOLVE could not resolve", id: "npm-peer-deps" },
  { cmd: "npm install -g foo", out: "npm error code EACCES\nnpm error syscall mkdir\nnpm error Error: EACCES: permission denied, mkdir '/usr/lib/node_modules'", id: "npm-eacces" },
  { cmd: "npm test", out: "npm error code ENOENT\nnpm error syscall open\nnpm error path /app/package.json\nnpm error enoent Could not read package.json", id: "npm-enoent-package" },
  { cmd: "npm install nope-nope", out: "npm error code E404\nnpm error 404 Not Found - GET https://registry.npmjs.org/nope-nope - Not found", id: "npm-registry-error" },
  { cmd: "npm start", out: "Error: listen EADDRINUSE: address already in use :::3000", id: "node-port-in-use", fix: "npx kill-port 3000" },
  { cmd: "vite", out: "Error: Port 5173 is already in use", id: "node-port-in-use", fix: "npx kill-port 5173" },
  { cmd: "npm ci", out: "npm error code EINTEGRITY\nnpm error sha512-abc integrity checksum failed", id: "node-modules-corrupt" },
  { cmd: "\u001b[0mnode app.js", out: "\u001b[31mError: Cannot find module \u001b[1m'express'\u001b[0m", id: "node-module-not-found", fix: "npm install express" },
  // Bun, Go, Rust, Ruby
  { cmd: "bun run src/index.ts", out: "error: Cannot find module 'zod' from '/app/src/index.ts'", id: "community-bun-errors-bun-module-not-found", fix: "bun add zod" },
  { cmd: "bun run src/index.ts", out: "error: Cannot find module './nope' from '/app/src/index.ts'", id: null },
  { cmd: "bun run export", out: "$ bun run src/export.ts\nerror: Cannot find package 'papaparse' from '/app/src/export.ts'\n\nBun v1.3.11 (Linux x64)\nerror: script \"export\" exited with code 1", id: "community-bun-errors-bun-module-not-found", fix: "bun add papaparse" },
  { cmd: "bun run check", out: '$ node check.js\n3 problems\nerror: script "check" exited with code 1', id: null },
  { cmd: "bun run biuld", out: 'error: Script not found "biuld"', id: "community-bun-errors-bun-script-not-found", fix: "bun run" },
  { cmd: "bun add nope-nope", out: "error: GET https://registry.npmjs.org/nope-nope - 404", id: "community-bun-errors-bun-registry-404" },
  { cmd: "go build ./...", out: "main.go:4:2: no required module provides package github.com/gin-gonic/gin; to add it:\n\tgo get github.com/gin-gonic/gin", id: "community-go-errors-go-mod-not-found", fix: "go get github.com/gin-gonic/gin" },
  { cmd: "go test ./...", out: "--- FAIL: TestAdd (0.00s)\n    add_test.go:9: got 3, want 4\nFAIL\nFAIL\texample.com/add\t0.002s", id: null },
  { cmd: "cargo build", out: "error[E0382]: borrow of moved value: `name`\n --> src/main.rs:4:20\nerror: could not compile `app` (bin \"app\") due to 1 previous error", id: null },
  { cmd: "cargo build", out: "error[E0425]: cannot find value `x` in this scope\n --> src/main.rs:2:5\nerror: could not compile `app` (bin \"app\") due to 1 previous error", id: null },
  { cmd: "ruby app.rb", out: "<internal:kernel>:85:in `require': cannot load such file -- sinatra (LoadError)", id: "community-ruby-errors-ruby-load-file", fix: "gem install sinatra" },
  // Git
  { cmd: "git push", out: "To github.com:a/b.git\n ! [rejected]        main -> main (non-fast-forward)\nerror: failed to push some refs to 'github.com:a/b.git'", id: "git-push-rejected", fix: "git pull --rebase" },
  { cmd: "git push", out: "remote: error: GH013: Repository rule violations found for refs/heads/main.\n ! [remote rejected] main -> main (push declined due to repository rule violations)\nerror: failed to push some refs to 'github.com:a/b.git'", id: null },
  { cmd: "git merge dev", out: "Auto-merging a.ts\nCONFLICT (content): Merge conflict in a.ts\nAutomatic merge failed; fix conflicts and then commit the result.", id: "git-merge-conflict", fix: "git status" },
  { cmd: "git status", out: "fatal: not a git repository (or any of the parent directories): .git", id: "git-not-repo", fix: "git init" },
  { cmd: "git checkout nope", out: "error: pathspec 'nope' did not match any file(s) known to git", id: "git-branch-not-found", fix: "git fetch --all" },
  { cmd: "git pull", out: "error: Your local changes to the following files would be overwritten by merge:\n\ta.ts\nPlease commit your changes or stash them before you merge.", id: "git-uncommitted-changes", fix: "git stash" },
  { cmd: "git pull", out: "error: The following untracked working tree files would be overwritten by merge:\n\ta.ts", id: "git-untracked-overwrite", fix: "git stash -u" },
  { cmd: "git clone git@github.com:a/b.git", out: "git@github.com: Permission denied (publickey).\nfatal: Could not read from remote repository.", id: "ssh-permission-denied" },
  // Python
  { cmd: "python app.py", out: "Traceback (most recent call last):\n  File \"app.py\", line 1, in <module>\nModuleNotFoundError: No module named 'flask'", id: "python-module-not-found", fix: "pip install flask" },
  { cmd: "python app.py", out: "ModuleNotFoundError: No module named 'google.cloud'", id: null },
  { cmd: "python app.py", out: "ModuleNotFoundError: No module named 'yaml'", id: "python-package-yaml", fix: "pip install PyYAML" },
  { cmd: "python app.py", out: "ModuleNotFoundError: No module named 'utils'", id: null },
  { cmd: "python app.py", out: "ImportError: cannot import name 'create_app' from 'app' (/work/app/__init__.py)", id: null },
  { cmd: "python app.py", out: "ImportError: cannot import name 'url_quote' from 'werkzeug.urls' (/usr/lib/python3/site-packages/werkzeug/urls.py)", id: "python-import-error", fix: "pip install --upgrade werkzeug" },
  { cmd: "pip install -r requirements.txt", out: "ERROR: Could not open requirements file: [Errno 2] No such file or directory: 'requirements.txt'", id: "pip-requirements-not-found" },
  { cmd: "python -m pytest", out: "FAILED tests/test_a.py::test_open - FileNotFoundError: [Errno 2] No such file or directory: 'x.json'\n1 failed, 12 passed", id: null },
  // Build
  { cmd: "cmake --build build", out: "main.obj : error LNK2019: unresolved external symbol foo referenced in function main", id: null },
  { cmd: "gcc main.c", out: "main.c:1:10: fatal error: zlib.h: No such file or directory", id: "header-not-found" },
  { cmd: "cl main.c", out: "main.c(1): fatal error C1083: Cannot open include file: 'config.h': No such file or directory", id: "header-not-found", fix: null },
  { cmd: "cmake -B build", out: "CMake Error at CMakeLists.txt:5 (find_package):\n  Could not find a package configuration file provided by \"fmt\" with any of\n  the following names:", id: "cmake-package-not-found", fix: "vcpkg install fmt" },
  { cmd: "make", out: "src/a.c:4:3: error: expected ';' before 'return'\nmake[1]: *** [Makefile:12: a.o] Error 1", id: null },
  // Docker
  { cmd: "docker ps", out: "Cannot connect to the Docker daemon at unix:///var/run/docker.sock. Is the docker daemon running?", id: "docker-daemon-not-running" },
  { cmd: "docker run -p 80:80 x", out: "docker: Error response from daemon: driver failed programming external connectivity: Bind for 0.0.0.0:80 failed: port is already allocated.", id: "docker-port-in-use", fix: "docker ps -q --filter publish=80 | xargs -r docker stop" },
  { cmd: "docker run --name my-db postgres", out: "docker: Error response from daemon: Conflict. The container name \"/my-db\" is already in use by container \"abc\".", id: "docker-container-exists", fix: "docker rm -f my-db" },
  { cmd: "docker run -p 80:80 nginx", out: "Unable to find image 'nginx:latest' locally\nlatest: Pulling from library/nginx\nStatus: Downloaded newer image for nginx:latest\ndocker: Error response from daemon: Bind for 0.0.0.0:80 failed: port is already allocated.", id: "docker-port-in-use", fix: "docker ps -q --filter publish=80 | xargs -r docker stop" },
  { cmd: "docker pull nope/nope", out: "Error response from daemon: pull access denied for nope/nope, repository does not exist or may require 'docker login'", id: "docker-image-not-found", fix: "docker login" },
  // DevOps and network tools
  { cmd: "kubectl get pods", out: "The connection to the server localhost:8080 was refused - did you specify the right host or port?", id: "k8s-connection-refused", fix: "kubectl cluster-info" },
  { cmd: "kubectl get pod web", out: 'Error from server (NotFound): pods "web" not found', id: "k8s-pod-not-found", fix: "kubectl get pods -A" },
  { cmd: "terraform plan", out: 'Error: Error acquiring the state lock\nLock Info:\n  ID: 1234', id: "tf-state-lock" },
  { cmd: "aws s3 ls", out: "Unable to locate credentials. You can configure credentials by running \"aws configure\".", id: "aws-credentials", fix: "aws sts get-caller-identity" },
  { cmd: "curl https://old.example.com", out: "curl: (60) SSL certificate problem: certificate has expired", id: "ssl-cert-expired" },
  { cmd: "ssh web1", out: "@@@@ WARNING: REMOTE HOST IDENTIFICATION HAS CHANGED! @@@@\nHost key verification failed.", id: "ssh-host-key-failed", fix: null },
  // System
  { cmd: "foo --version", out: "bash: line 1: foo: command not found", id: "system-command-not-found" },
  { cmd: "foo --version", out: "'foo' is not recognized as an internal or external command,\noperable program or batch file.", id: "system-command-not-found" },
  { cmd: "foo --version", out: "/bin/sh: 1: foo: not found", id: "system-command-not-found" },
  { cmd: "dd if=/dev/zero of=big", out: "dd: writing to 'big': No space left on device", id: "system-disk-full" },

  // Ordinary failures: the AI must keep working.
  { cmd: "bun test", out: "error: expect(received).toBe(expected)\nExpected: \"ENOENT\"\nReceived: \"EACCES\"\n(fail) reports the code [2ms]\n 3 pass\n 1 fail", id: null },
  { cmd: "npm test", out: "FAIL src/http.test.ts\n  ✕ retries on ETIMEDOUT (4 ms)\n  expected 429 Too Many Requests\nTests: 1 failed, 20 passed", id: null },
  { cmd: "npm test", out: "✕ user is undefined when logged out\nTypeError: Cannot read properties of undefined (reading 'id')\nTests: 1 failed", id: null },
  { cmd: "npm test", out: "SyntaxError: Unexpected end of JSON input\n    at JSON.parse (<anonymous>)\n    at parse (src/config.ts:4:15)\nTests: 1 failed", id: null },
  { cmd: "npm test", out: "● Console\n  requires a node with 3 children\n  AssertionError: tree node requires 2 leaves, node has 1", id: null },
  { cmd: "npm run build", out: "src/a.ts(3,7): error TS2322: Type 'string' is not assignable to type 'number'.", id: null },
  { cmd: "npm run lint", out: "src/a.ts\n  3:7  error  'x' is assigned a value but never used  no-unused-vars\n\n✖ 1 problem", id: null },
  { cmd: "grep -rn 'Permission denied' src && false", out: "src/errors.ts:4:  denied: \"Permission denied\",", id: null },
  { cmd: "git log --oneline | grep zzz; git status; false", out: "HEAD detached at 1a2b3c4\nnothing to commit, working tree clean", id: null },
  { cmd: "git status -sb; exit 1", out: "Your branch and 'origin/dev' have diverged,\nand have 2 and 3 different commits each, respectively.", id: null },
  { cmd: "cat missing.txt", out: "cat: missing.txt: No such file or directory", id: null },
  { cmd: "ls /root", out: "ls: cannot open directory '/root': Permission denied", id: null },
  { cmd: "curl -f https://api.test/x", out: "curl: (22) The requested URL returned error: 404: Not Found", id: null },
  { cmd: "node app.js", out: "Error: Cannot find module 'x; rm -rf ~'", id: null },
  { cmd: "npm run e2e", out: "Error: connect ECONNREFUSED 127.0.0.1:3000\nConnection refused", id: null },
  { cmd: "python -m pytest", out: "E   assert resp.status_code == 200\nE   assert 404 == 200\n1 failed", id: null },
  { cmd: "gh run view 1 --log-failed", out: "build\tRun tests\tError: Process completed with exit code 1.", id: null },
  { cmd: "gh pr checks", out: "build  fail  1m2s\nCache miss for key node-20", id: null },
  { cmd: "terraform validate", out: "Error: Unsupported argument\n  on main.tf line 3, in resource \"aws_s3_bucket\" \"b\":\nAn argument named \"foo\" is not expected here.", id: null },
  { cmd: "npm audit", out: "lodash  <4.17.21\nSeverity: high\nCommand Injection - CVE-2021-23337\n1 high severity vulnerability", id: null },
  { cmd: "make test", out: "test_scheduler: 3 ok, job Pending -> Running mismatch\nFAIL", id: null },
  { cmd: "git diff --exit-code", out: "diff --git a/a.md b/a.md\n+Run `ulimit -n` when you see Too many open files.", id: null },
]
