#!/usr/bin/env bash
# Runs inside CheerpX Linux to display a 32-bit Windows .exe edge-to-edge on the KMS canvas.
set -e

TARGET_EXE="$1"

# Minimal Openbox config: removes titlebars/borders and maximizes every window edge-to-edge
mkdir -p /root/.config/openbox
cat << 'EOF' > /root/.config/openbox/rc.xml
<?xml version="1.0" encoding="UTF-8"?>
<openbox_config xmlns="http://openbox.org/3.4/rc">
  <applications>
    <application class="*">
      <decor>no</decor>
      <maximized>true</maximized>
      <fullscreen>yes</fullscreen>
    </application>
  </applications>
</openbox_config>
EOF

# Start lightweight Xorg bound to CheerpX's KMS framebuffer, then launch borderless Openbox + Wine
cat << EOF > /root/.xinitrc
openbox &
sleep 0.4
exec /usr/bin/wine "${TARGET_EXE}"
EOF
chmod +x /root/.xinitrc

exec xinit /root/.xinitrc -- /usr/bin/Xorg :0 -nolisten tcp
