import json
import os
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'native'))
import agents


class AgentsTest(unittest.TestCase):
    def test_registered_folders(self):
        with tempfile.TemporaryDirectory() as temp, patch.object(Path, 'home', return_value=Path(temp)), patch.dict(os.environ, {'CODEX_HOME': temp}):
            root = Path(temp)
            repo = root / 'Un proyecto'
            repo.mkdir()
            (root / '.codex-global-state.json').write_text(json.dumps({'local-projects': {'a': {'rootPaths': [str(repo), '/missing']}}}))
            (root / '.claude.json').write_text(json.dumps({'projects': {str(repo): {}}}))
            with patch.object(sys, 'platform', 'darwin'):
                space = root / 'Library/Application Support/Cursor/User/workspaceStorage/id'
                space.mkdir(parents=True)
                (space / 'workspace.json').write_text(json.dumps({'folder': repo.as_uri()}))
                for agent in ['codex', 'cursor', 'claude']:
                    self.assertEqual(agents.recent_projects(agent), [str(repo)])


if __name__ == '__main__':
    unittest.main()
