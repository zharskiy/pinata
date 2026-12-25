# Workspace

This session runs in a sandbox that mounts the whole workspace folder `{{workspaceRoot}}`, not only the current project. The other folders in it are neighbouring projects.

When the work depends on something another project owns, or changes something another project relies on, list `{{workspaceRoot}}` and read that project before deciding.
