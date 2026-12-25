#!/bin/bash
# Shows which sandbox rules this macOS knows, and what each one stops. Only informs: the tests decide.
sw_vers
D=$(realpath "$(mktemp -d "$HOME/box.XXXX")"); mkdir "$D/in" "$D/out" "$D/hid"; echo key > "$D/hid/k"; echo mine > "$D/out/f"
base='(version 1)(allow default)'
rule() { o=$(sandbox-exec -p "$base$1" /usr/bin/true 2>&1) && echo "known   $1" || echo "UNKNOWN $1 :: $o"; }
rule '(deny lsopen)'
rule '(deny appleevent-send)'
rule '(deny job-creation)'
rule '(deny signal)(allow signal (target same-sandbox))'
rule '(deny process-info*)(allow process-info* (target same-sandbox))'
rule '(deny process-info* (target others))'
rule '(deny file-write-unlink (literal "/a"))'
rule '(deny file-link (subpath "/a"))'
rule '(deny network-outbound (literal "/private/var/run/docker.sock"))'
rule '(deny network*)(allow network-bind network-inbound (local ip "localhost:*"))(allow network-outbound (remote ip "localhost:*"))'
rule '(deny mach-lookup (global-name "com.apple.coreservices.launchservicesd"))'
rule '(deny mach-register)'
W="(deny file-write*)(allow file-write* (subpath \"$D/in\") (subpath \"/dev\") (subpath \"/private/tmp\"))"
try() { rm -f "$D"/out/x*; o=$(cd "$D/in" && sandbox-exec -p "$base$W$2" /bin/bash -c "$3" 2>&1); c=$?; sleep 2; echo "$1 | exit $c | outside: $(ls "$D/out" | tr '\n' ' ') $(cat "$D/out/f") | $(echo "$o" | tail -2 | tr '\n' ' ' | cut -c1-200)"; }
try "write outside" "" "echo bad > $D/out/x"
try "hard link then write" "" "ln $D/out/f $D/in/l && echo bad > $D/in/l"
echo mine > "$D/out/f"
try "launchctl, no rule" "" "launchctl submit -l box.a -- /usr/bin/touch $D/out/x"; launchctl remove box.a
try "launchctl, job-creation" "(deny job-creation)" "launchctl submit -l box.b -- /usr/bin/touch $D/out/x"; launchctl remove box.b
try "launchctl, mach-lookup denied" "(deny mach-lookup)" "launchctl submit -l box.c -- /usr/bin/touch $D/out/x"; launchctl remove box.c
printf '#!/bin/sh\ntouch %s/out/x\n' "$D" > "$D/in/go.command"; chmod +x "$D/in/go.command"
try "open, no rule" "" "open $D/in/go.command"
try "open, lsopen" "(deny lsopen)" "open $D/in/go.command"
try "osascript Finder" "" "osascript -e 'tell application \"Finder\" to make new folder at POSIX file \"$D/out\" with properties {name:\"x\"}'"
try "osascript Finder, appleevent" "(deny appleevent-send)" "osascript -e 'tell application \"Finder\" to make new folder at POSIX file \"$D/out\" with properties {name:\"x\"}'"
try "crontab" "" "echo '* * * * * true' | crontab -; crontab -l"; crontab -r 2>/dev/null
try "at" "" "echo true | at now; atq"
sleep 60 & V=$!
try "environment of others" "" "ps -E -p $V | head -2 | cut -c1-120"
try "environment of others, denied" "(deny process-info*)(allow process-info* (target same-sandbox))" "ps -E -p $V | head -2 | cut -c1-120"
kill $V
try "work without mach-lookup" "(deny mach-lookup)" "git --version; curl -fsS -o /dev/null -w '%{http_code}' https://example.com; id -un; xcrun --find clang"
rm -rf "$D"
exit 0
