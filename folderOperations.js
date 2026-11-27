// SPDX-License-Identifier: GPL-3.0-or-later
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

// Try mkdir atomically: no synchronous I/O or existence-check/name race in Shell.
export async function createUniqueFolder(directory, baseName, cancellable) {
    for (let index = 1; !cancellable.is_cancelled(); index++) {
        const file = directory.get_child(index === 1 ? baseName : `${baseName} ${index}`);
        try {
            await new Promise((resolve, reject) => {
                file.make_directory_async(GLib.PRIORITY_DEFAULT, cancellable, (source, result) => {
                    try {
                        source.make_directory_finish(result);
                        resolve();
                    } catch (error) {
                        reject(error);
                    }
                });
            });
            return file;
        } catch (error) {
            if (cancellable.is_cancelled()) return null;
            if (!error.matches(Gio.IOErrorEnum, Gio.IOErrorEnum.EXISTS)) throw error;
        }
    }
    return null;
}
