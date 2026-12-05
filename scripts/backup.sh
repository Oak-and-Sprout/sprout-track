#!/bin/bash

# This script creates a backup of the project directory
# It stops the service before backup and starts it afterward
# Excludes .next and node_modules directories
#
# BACKUP_KEEP (environment variable, or a BACKUP_KEEP= line in .env) limits how many
# of these backups are kept: after a successful backup only the newest BACKUP_KEEP
# remain. Unset or 0 keeps every backup.

# Get the directory name of the project and its parent
PROJECT_DIR=$(dirname "$(dirname "$(readlink -f "$0")")")
PARENT_DIR=$(dirname "$PROJECT_DIR")
PROJECT_NAME=$(basename "$PROJECT_DIR")
BACKUP_DIR="${PARENT_DIR}/${PROJECT_NAME}_backup_$(date +%Y%m%d_%H%M%S)"
SCRIPT_DIR="$(dirname "$(readlink -f "$0")")"

# Stop the service before backup
echo "Stopping service before backup..."
"$SCRIPT_DIR/service.sh" stop
if [ $? -ne 0 ]; then
    echo "Error: Failed to stop service!"
    exit 1
fi

# Create backup
echo "Creating backup in $BACKUP_DIR..."
mkdir -p "$BACKUP_DIR"

# Exclude .next, node_modules, and the backup directory itself when copying
rsync -av --exclude='.next' --exclude='node_modules' --exclude="*_backup_*" "$PROJECT_DIR/" "$BACKUP_DIR/"
BACKUP_STATUS=$?

# Start the service after backup
echo "Starting service after backup..."
"$SCRIPT_DIR/service.sh" start

if [ $BACKUP_STATUS -eq 0 ]; then
    echo "Backup completed successfully!"
    echo "Backup location: $BACKUP_DIR"

    if [ -z "$BACKUP_KEEP" ] && [ -f "$PROJECT_DIR/.env" ]; then
        BACKUP_KEEP=$(grep -m1 '^BACKUP_KEEP=' "$PROJECT_DIR/.env" | cut -d= -f2- | tr -d '"' | tr -d "'" | tr -d '[:space:]')
    fi
    if [ -n "$BACKUP_KEEP" ] && ! [[ "$BACKUP_KEEP" =~ ^[0-9]+$ ]]; then
        echo "Warning: BACKUP_KEEP='$BACKUP_KEEP' is not a whole number; keeping all backups."
    elif [ -n "$BACKUP_KEEP" ] && [ "$BACKUP_KEEP" -gt 0 ]; then
        # Only directories named like the ones this script makes. The timestamp in the
        # name sorts newest first, so the one just made is never removed.
        find "$PARENT_DIR" -mindepth 1 -maxdepth 1 -type d \
            -name "${PROJECT_NAME}_backup_[0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9]_[0-9][0-9][0-9][0-9][0-9][0-9]" \
            | sort -r | tail -n +"$((BACKUP_KEEP + 1))" \
            | while IFS= read -r OLD_BACKUP; do
                echo "Removing old backup $OLD_BACKUP (BACKUP_KEEP=$BACKUP_KEEP)..."
                rm -rf -- "$OLD_BACKUP"
            done
    fi
else
    echo "Error: Backup failed!"
    exit 1
fi
