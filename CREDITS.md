# Credits

## omp

The role names, routing descriptions and model-role semantics follow
[oh-my-pi](https://github.com/can1357/oh-my-pi) (MIT), the omp reference: its `docs/models.md` and models/roles page.
The role file format and the `tools` / `model` / `thinkingLevel` / `output` frontmatter follow omp's agent files. This
repository does not vendor omp code; it implements a compatible subset and rejects omp-only fields it cannot honor.

## LangChain

The design of bounded, verifiable agent work draws on *Building Persistent Agents* by Sydney Runkle, Victor Moreira,
Harrison Chase and Nathan Drezner (LangChain, 8 December 2026). No text from that article is reproduced here.

## Persistent mode

The companion persistent plugin, `pi-roam-persistent`, credits MiaAI-Lab's `omp-persistent-mode` (MIT, © 2026
MiaAI-Lab). Roles are consumed there through the catalog artifact this plugin writes.
