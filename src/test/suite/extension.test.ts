import * as assert from 'assert';
import * as vscode from 'vscode';

suite('Spike A & B - DOM Extraction Test Suite', () => {
    test('Check what markdown.api.render outputs', async () => {
        const result = await vscode.commands.executeCommand('markdown.api.render', '```ts\nconst a = 1;\n```\n\n$E=mc^2$');
        console.log("RENDERED HTML:", result);
        assert.ok(result);
    });
});
