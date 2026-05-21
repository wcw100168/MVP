import * as path from 'path';
import { runTests } from '@vscode/test-electron';

async function main() {
    try {
        const extensionDevelopmentPath = path.resolve(__dirname, '../../');
        const extensionTestsPath = path.resolve(__dirname, './suite/index');

        // 安裝並啟動 VSCode，自動執行 `extensionTestsPath` 裡的測試邏輯
        await runTests({
            extensionDevelopmentPath,
            extensionTestsPath,
            launchArgs: ['--disable-extensions'] // 乾淨環境
        });
    } catch (err) {
        console.error('Failed to run tests');
        process.exit(1);
    }
}

main();
