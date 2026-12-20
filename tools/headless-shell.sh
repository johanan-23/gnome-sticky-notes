#!/bin/bash
# Run the extension inside a throwaway headless GNOME Shell and drive it.
# Nothing touches the desktop you are logged in to: the test shell gets its
# own D-Bus session, XDG folders and keyfile settings.
#
#   tools/headless-shell.sh start          install the working tree and start
#   tools/headless-shell.sh eval 'JS'      run JS in the test shell, print result
#   tools/headless-shell.sh run 'JS'       run an async body with T; prints JSON
#   tools/headless-shell.sh shot FILE.png  screenshot the virtual monitor
#   tools/headless-shell.sh click X Y [B]  click at monitor pixel X,Y (B=3: right)
#   tools/headless-shell.sh drag X1 Y1 X2 Y2   press, move over frames, release
#   tools/headless-shell.sh type 'text'    type into the focused widget
#   tools/headless-shell.sh key NAME [MODS]    e.g. key b Control_L, key Escape
#   tools/headless-shell.sh prefs          open the preferences window in it
#   tools/headless-shell.sh enable|disable toggle the extension
#   tools/headless-shell.sh reload         stop, reinstall the working tree, start
#   tools/headless-shell.sh log            print the shell's log
#   tools/headless-shell.sh info           print the test folder and bus address
#   tools/headless-shell.sh stop           stop the shell and delete its folder
#
# `run` bodies get T (tools/headless-helper/extension.js): T.ext, T.board,
# T.view(), T.box(), T.click(), T.drag(), T.type(), T.key(), T.waitFor() and
# more. `return` a JSON-able value. The UI suite (npm run test:ui) is built
# on the same helper.
#
# SNH_ID picks an instance, so two test shells can run side by side.
set -euo pipefail
cd "$(dirname "$0")/.."

uuid="$(python3 -c 'import json; print(json.load(open("extension/metadata.json"))["uuid"])')"
helper="headless-helper@test.local"
instance="${SNH_ID:-0}"
display="wayland-snh-$instance"
tmp="${TMPDIR:-/tmp}"
# Wayland socket paths must fit in 108 bytes, so keep the folder short.
state_file="$tmp/sticky-notes-headless-$instance.path"

dir() {
    [[ -f "$state_file" ]] || { echo "not running; use: $0 start" >&2; exit 1; }
    cat "$state_file"
}

bus() { cat "$(dir)/bus"; }

call() {
    DBUS_SESSION_BUS_ADDRESS="$(bus)" gdbus call --session \
        -d org.gnome.Shell -o /org/gnome/Shell -m "$@"
}

eval_js() {
    local out
    # gdbus parses arguments as GVariant text; a JSON string literal is one.
    out="$(call org.gnome.Shell.Eval "$(json "$1")")"
    echo "$out"
    [[ "$out" == "(true,"* ]]
}

json() { python3 -c 'import json,sys; print(json.dumps(sys.argv[1]))' "$1"; }

# Runs an async body with T and prints {"ok":..., "value"|"error":...}.
run_js() {
    local d out
    d="$(dir)"
    out="$d/results/cli-$$-$RANDOM.json"
    eval_js "__run($(json "$1"), '$out')" >/dev/null
    wait_for 600 test -s "$out" || { echo "no result after 300 s" >&2; exit 1; }
    cat "$out"; echo
    grep -q '"ok":true' "$out" || { rm -f "$out"; exit 1; }
    rm -f "$out"
}

wait_for() {
    local tries=$1; shift
    for ((i = 0; i < tries; i++)); do
        "$@" >/dev/null 2>&1 && return 0
        timeout 0.5 tail -f /dev/null || true
    done
    return 1
}

install_into() {
    local ext="$1/data/gnome-shell/extensions"
    rm -rf "${ext:?}/$uuid"
    mkdir -p "$ext/$uuid/schemas" "$ext/$helper"
    cp extension/metadata.json extension/*.js extension/stylesheet.css "$ext/$uuid/"
    cp -a extension/prefs "$ext/$uuid/"
    cp -a extension/icons "$ext/$uuid/"
    cp extension/schemas/*.gschema.xml "$ext/$uuid/schemas/"
    glib-compile-schemas "$ext/$uuid/schemas"

    local version
    version="$(gnome-shell --version | grep -oE '[0-9]+' | head -1)"
    cat >"$ext/$helper/metadata.json" <<EOF
{"uuid": "$helper", "name": "Headless test helper", "description": "Test only", "shell-version": ["$version"]}
EOF
    cp tools/headless-helper/extension.js "$ext/$helper/"
}

start() {
    if [[ -f "$state_file" ]] && kill -0 "$(cat "$(cat "$state_file")/pid")" 2>/dev/null; then
        echo "already running in $(cat "$state_file"); use: $0 stop" >&2
        exit 1
    fi
    local d
    d="$(mktemp -d "$tmp/snh.XXXX")"
    chmod 700 "$d"
    mkdir -p "$d/data" "$d/config" "$d/cache" "$d/run" "$d/results"
    chmod 700 "$d/run"
    echo "$d" >"$state_file"
    install_into "$d"

    cat >"$d/run.sh" <<EOF
#!/bin/bash
export XDG_DATA_HOME=$d/data XDG_CONFIG_HOME=$d/config XDG_CACHE_HOME=$d/cache XDG_RUNTIME_DIR=$d/run
# dconf cannot write from some sandboxes; a keyfile keeps settings working.
export GSETTINGS_BACKEND=keyfile
export GTK_A11Y=none
unset WAYLAND_DISPLAY DISPLAY
# GNOME Shell needs a system bus (logind, time limits). Containers such as
# CI have none, so give this session a private, empty one; it lives in this
# process group and ends with the shell.
if [[ ! -S /run/dbus/system_bus_socket && -z "\${DBUS_SYSTEM_BUS_ADDRESS:-}" ]]; then
    dbus-daemon --session --address=unix:path=$d/run/system_bus --nofork --nopidfile &
    export DBUS_SYSTEM_BUS_ADDRESS=unix:path=$d/run/system_bus
    for _ in \$(seq 50); do [[ -S $d/run/system_bus ]] && break; sleep 0.1; done
fi
# D-Bus-activated services (the preferences window among them) must see the
# test folders and display too, not the logged-in desktop's.
dbus-update-activation-environment XDG_DATA_HOME XDG_CONFIG_HOME XDG_CACHE_HOME \\
    XDG_RUNTIME_DIR GSETTINGS_BACKEND GTK_A11Y WAYLAND_DISPLAY=$display
gsettings set org.gnome.shell disable-user-extensions false
gsettings set org.gnome.shell welcome-dialog-last-shown-version '999'
echo "\$DBUS_SESSION_BUS_ADDRESS" >$d/bus
# Without a GPU (CI containers) Shell turns animations off, which would skip
# every slide and fade the tests check; --force-animations keeps them on.
exec gnome-shell --headless --wayland --no-x11 --force-animations \\
    --virtual-monitor 1280x800 --wayland-display=$display
EOF
    chmod +x "$d/run.sh"
    setsid dbus-run-session -- "$d/run.sh" >"$d/shell.log" 2>&1 &
    echo $! >"$d/pid"

    wait_for 60 test -s "$d/bus" || { echo "no D-Bus session; see $d/shell.log" >&2; exit 1; }
    wait_for 120 call org.gnome.Shell.Extensions.ListExtensions \
        || { echo "shell did not start; see $d/shell.log" >&2; exit 1; }
    # Extensions listed in enabled-extensions before startup can stay
    # INITIALIZED, so enable them explicitly once the shell is up.
    call org.gnome.Shell.Extensions.EnableExtension "$helper" >/dev/null
    wait_for 40 eval_js 'if (!globalThis.T) throw new Error(); true' \
        || { echo "helper did not enable; see $d/shell.log" >&2; exit 1; }
    enable
    echo "running in $d (log: $d/shell.log)"
}

enable() {
    call org.gnome.Shell.Extensions.EnableExtension "$uuid" >/dev/null
    # Enabling goes through a settings change, so it lands a moment later.
    wait_for 40 eval_js "if (Main.extensionManager.lookup('$uuid').state !== 1) throw new Error(); true" \
        || { echo "extension did not enable:" >&2; eval_js "JSON.stringify(Main.extensionManager.lookup('$uuid'))" >&2; exit 1; }
}

disable() {
    call org.gnome.Shell.Extensions.DisableExtension "$uuid" >/dev/null
    wait_for 40 eval_js "if (Main.extensionManager.lookup('$uuid').state === 1) throw new Error(); true"
}

prefs() {
    local d
    d="$(dir)"
    XDG_DATA_HOME=$d/data XDG_CONFIG_HOME=$d/config XDG_CACHE_HOME=$d/cache \
        XDG_RUNTIME_DIR=$d/run WAYLAND_DISPLAY=$display GSETTINGS_BACKEND=keyfile \
        DBUS_SESSION_BUS_ADDRESS="$(bus)" \
        setsid gnome-extensions prefs "$uuid" >>"$d/prefs.log" 2>&1 &
    wait_for 40 eval_js "if (!global.get_window_actors().length) throw new Error(); true" \
        || { echo "preferences window did not open; see $d/prefs.log" >&2; exit 1; }
    echo "preferences open"
}

shot() {
    local path
    path="$(realpath -m "$1")"
    run_js "return await T.shot($(json "$path"));" >/dev/null
    echo "$path"
}

stop() {
    local d
    d="$(dir)"
    if [[ -f "$d/pid" ]]; then
        # dbus-run-session was started with setsid: end its whole group.
        kill -- -"$(cat "$d/pid")" 2>/dev/null || true
    fi
    # The document portal's FUSE mount can outlive the session for a moment.
    for _ in 1 2 3 4 5 6; do
        fusermount3 -uz "$d/run/doc" 2>/dev/null || fusermount -uz "$d/run/doc" 2>/dev/null || true
        rm -rf "$d" 2>/dev/null && break
        timeout 0.5 tail -f /dev/null || true
    done
    rm -f "$state_file"
    if [[ -e "$d" ]]; then
        echo "could not remove $d; remove it by hand" >&2
    fi
    echo "stopped"
}

keys() { python3 -c 'import json,sys; print(json.dumps(sys.argv[1].split()))' "${1:-}"; }

case "${1:-}" in
    start) start ;;
    eval) eval_js "$2" ;;
    run) run_js "$2" ;;
    shot) shot "$2" ;;
    click) run_js "await T.click($2, $3, ${4:-1});" >/dev/null ;;
    drag) run_js "await T.drag($2, $3, $4, $5);" >/dev/null ;;
    type) run_js "await T.type($(json "$2"));" >/dev/null ;;
    key) run_js "await T.key($(json "$2"), $(keys "${3:-}"));" >/dev/null ;;
    prefs) prefs ;;
    enable) enable ;;
    disable) disable ;;
    reload) stop; start ;;
    log) cat "$(dir)/shell.log" ;;
    info) d="$(dir)"; echo "dir=$d"; echo "bus=$(cat "$d/bus")"; echo "display=$display" ;;
    stop) stop ;;
    *) sed -n '2,26p' "$0"; exit 2 ;;
esac
