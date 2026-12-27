#!/bin/sh
# Donne au hub la connexion GitHub de ce serveur, pour installer aussi les dépôts privés auxquels ton compte a accès.
# À lancer une fois, avec l'utilisateur qui est connecté à GitHub : sh github.sh
cd "$(dirname "$0")" || exit 1
jeton=$(gh auth token --hostname github.com 2>/dev/null)
# Pas de gh, ou pas connecté : peut-être que git, lui, connaît le compte.
[ -n "$jeton" ] || jeton=$(printf 'protocol=https\nhost=github.com\n\n' | GIT_TERMINAL_PROMPT=0 GCM_INTERACTIVE=never GIT_ASKPASS=true SSH_ASKPASS=true git credential fill 2>/dev/null | sed -n 's/^password=//p')
if [ -z "$jeton" ]; then
  echo "Ce serveur n'est pas connecté à GitHub (une clé SSH ne suffit pas)."
  echo "Installe l'outil gh (https://cli.github.com), fais « gh auth login », puis relance : sh github.sh"
  exit 1
fi
umask 077
[ -f .env ] || cp .env.example .env
{ grep -v '^GITHUB_TOKEN=' .env; printf 'GITHUB_TOKEN=%s\n' "$jeton"; } > .env.neuf && mv .env.neuf .env && chmod 600 .env
docker compose up -d && echo "C'est fait : le hub utilise maintenant ta connexion GitHub. Les jeux qui manquaient s'installent."
