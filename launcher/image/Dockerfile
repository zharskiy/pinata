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

ARG PI_VERSION

RUN test -n "${PI_VERSION}" || { echo "PI_VERSION build argument is required" >&2; exit 1; } \
 && npm install --global "@earendil-works/pi-coding-agent@${PI_VERSION}" \
 && npm cache clean --force

RUN mkdir -p /opt/pinata/render \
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
