FROM node:24-bookworm-slim@sha256:115c0283a4266dd3efe6c0cd3841738842d8fd66fb8b4fd2eebbaee2ff7d27b8

ENV DEBIAN_FRONTEND=noninteractive \
    LANG=C.UTF-8 \
    NPM_CONFIG_UPDATE_NOTIFIER=false \
    NPM_CONFIG_FUND=false \
    NPM_CONFIG_AUDIT=false

RUN apt-get update \
 && apt-get install -y --no-install-recommends git ripgrep fd-find ncurses-term openssh-client ca-certificates socat netcat-openbsd curl jq python3 python3-venv make unzip less procps xz-utils \
 && ln -s /usr/bin/fdfind /usr/local/bin/fd \
 && rm -rf /var/lib/apt/lists/*

RUN userdel --remove node \
 && groupadd --gid 1000 pi \
 && useradd --uid 1000 --gid 1000 --create-home --home-dir /home/pi --shell /bin/bash pi

COPY extra-ca/ /usr/local/share/ca-certificates/pinata/

RUN chmod 0755 /usr/local/share/ca-certificates/pinata \
 && find /usr/local/share/ca-certificates/pinata -type f -exec chmod 0644 {} + \
 && update-ca-certificates

ARG NODE_EXTRA_CA_CERTS=/etc/ssl/certs/ca-certificates.crt

COPY lock/ /opt/pinata/lock/

ARG PI_VERSION

RUN test -n "${PI_VERSION}" || { echo "PI_VERSION build argument is required" >&2; exit 1; } \
 && if [ ! -e /opt/pinata/lock/pnpm-lock.yaml ]; then \
      npm install --global "@earendil-works/pi-coding-agent@${PI_VERSION}" \
   && npm cache clean --force; \
    else \
      pnpm_spec="$(node -p 'require("/opt/pinata/lock/package.json").packageManager')" \
   && pnpm_version="${pnpm_spec#pnpm@}" \
   && pnpm_version="${pnpm_version%%+*}" \
   && pnpm_tarball="/tmp/pnpm/pnpm-${pnpm_version}.tgz" \
   && mkdir /tmp/pnpm \
   && npm pack --loglevel=warn --pack-destination /tmp/pnpm "pnpm@${pnpm_version}" \
   && { echo "${pnpm_spec##*+sha512.}  ${pnpm_tarball}" | sha512sum --check --strict --quiet - \
     || { echo "pnpm ${pnpm_version} from the registry does not match the sha512 in packageManager" >&2; exit 1; }; } \
   && tar -xOzf "${pnpm_tarball}" package/package.json \
    | node -e 'const manifest = JSON.parse(require("fs").readFileSync(0, "utf8")); if (Object.keys({ ...manifest.dependencies, ...manifest.optionalDependencies }).length > 0) { console.error(`pnpm ${process.argv[1]} fetches code that the sha512 in packageManager does not cover; pin a pnpm whose npm package holds all of it, such as pnpm 11`); process.exit(1); }' "${pnpm_version}" \
   && npm install --global --ignore-scripts --offline "${pnpm_tarball}" \
   && cd /opt/pinata/lock \
   && pnpm install --frozen-lockfile --prod --ignore-scripts --ignore-pnpmfile --store-dir /tmp/pnpm/store \
   && pi_version="$(PI_SKIP_VERSION_CHECK=1 PI_TELEMETRY=0 /opt/pinata/lock/node_modules/.bin/pi --version)" \
   && { [ "${pi_version}" = "${PI_VERSION}" ] \
     || { echo "the locked pi prints version ${pi_version}, not ${PI_VERSION}" >&2; exit 1; }; } \
   && rm -rf /tmp/pnpm /root/.cache/pnpm /root/.local/state/pnpm \
   && npm cache clean --force; \
    fi

ENV PATH="${PATH}:/opt/pinata/lock/node_modules/.bin"

RUN mkdir -p /opt/pinata/render \
 && printf '%s\n' 'PATH="${PATH}:/opt/pinata/lock/node_modules/.bin"' > /etc/profile.d/pinata-lock.sh \
 && install -d -o pi -g pi /home/pi/.pi /home/pi/.pi/agent \
 && printf '#!/bin/sh\necho "pi %s is managed by the sandbox and follows pinata"\n' "${PI_VERSION}" > /usr/local/bin/pinata-self-update \
 && printf '%s\n' '#!/bin/sh' 'echo "pinata commands run on the host; ask the user to run pinata $* there" >&2' 'exit 2' > /usr/local/bin/pinata \
 && chmod 0755 /usr/local/bin/pinata-self-update /usr/local/bin/pinata

ENV HOME=/home/pi \
    PI_SKIP_VERSION_CHECK=1 \
    PI_TELEMETRY=0 \
    PI_SELF_UPDATE_COMMAND=/usr/local/bin/pinata-self-update

WORKDIR /home/pi

COPY proxy-ca/ /usr/local/share/ca-certificates/pinata/

RUN find /usr/local/share/ca-certificates/pinata -type f -exec chmod 0644 {} + \
 && update-ca-certificates

ARG PINATA_PACKAGES

RUN if [ -n "${PINATA_PACKAGES}" ]; then \
      apt-get update \
   && apt-get install -y --no-install-recommends ${PINATA_PACKAGES} \
   && rm -rf /var/lib/apt/lists/*; \
    fi

ARG PINATA_NPM_GLOBAL

RUN if [ -n "${PINATA_NPM_GLOBAL}" ]; then \
      npm install --global ${PINATA_NPM_GLOBAL} \
   && npm cache clean --force; \
    fi

COPY trust-jdk.sh jdk-net.properties /usr/local/lib/pinata/

RUN chmod 0755 /usr/local/lib/pinata/trust-jdk.sh \
 && chmod 0644 /usr/local/lib/pinata/jdk-net.properties

# image.dockerfile

USER root

RUN /usr/local/lib/pinata/trust-jdk.sh

COPY bash-env.sh forwarder.mjs /usr/local/lib/pinata/

COPY entrypoint.sh /usr/local/bin/pinata-entrypoint

RUN chmod 0644 /usr/local/lib/pinata/bash-env.sh /usr/local/lib/pinata/forwarder.mjs \
 && chmod 0755 /usr/local/bin/pinata-entrypoint \
 && touch /etc/bash.bashrc \
 && { grep -qxF '. /usr/local/lib/pinata/bash-env.sh' /etc/bash.bashrc || { printf '%s\n' '. /usr/local/lib/pinata/bash-env.sh' | cat - /etc/bash.bashrc > /etc/bash.bashrc.new && mv /etc/bash.bashrc.new /etc/bash.bashrc; }; }

ENV BASH_ENV=/usr/local/lib/pinata/bash-env.sh

USER pi

WORKDIR /home/pi

ENTRYPOINT ["/usr/local/bin/pinata-entrypoint"]

CMD []
