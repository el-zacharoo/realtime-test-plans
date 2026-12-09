import { suiteUrl } from "../lib/plan";
import { testLabel, type SuiteNode } from "../lib/volume";

function TreeItem({ node, depth }: { node: SuiteNode; depth: number }) {
    return (
        <li>
            <div className="tree-row" style={{ paddingLeft: depth * 18 }}>
                <a href={suiteUrl(node.id)} target="_blank" rel="noreferrer">
                    {node.title}
                </a>
                <span className="count">{testLabel(node.totalCases)}</span>
            </div>
            {node.children.length > 0 ? (
                <ul>
                    {node.children.map((child) => (
                        <TreeItem key={child.id} node={child} depth={depth + 1} />
                    ))}
                </ul>
            ) : null}
        </li>
    );
}

export function SuiteTree({ node }: { node: SuiteNode }) {
    if (!node.children.length) {
        return <p className="note">{testLabel(node.directCases)} sit directly in this suite.</p>;
    }

    return (
        <div className="tree-wrap">
            {node.directCases > 0 ? (
                <p className="note">{testLabel(node.directCases)} sit directly in this suite, as well as the folders below.</p>
            ) : null}
            <ul className="tree">
                {node.children.map((child) => (
                    <TreeItem key={child.id} node={child} depth={0} />
                ))}
            </ul>
        </div>
    );
}
