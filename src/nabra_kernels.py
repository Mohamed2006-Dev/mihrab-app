"""Use FLA's Windows/Triton causal convolution with Qwen's tensor layout."""
def enable():
    # Python 3.11 inspect can truncate source at lambdas in stacked decorators
    # (FLA issue #786). Supply the AST-delimited function only in that case.
    import inspect,re,ast,linecache
    if not getattr(inspect.getsourcelines,'_fla_compat',False):
        original=inspect.getsourcelines
        def source_lines(obj):
            lines,start=original(obj)
            if getattr(obj,'__module__','').startswith('fla.') and not re.search(r'^\s*def\s+\w+\s*\(',''.join(lines),re.M):
                all_lines=linecache.getlines(obj.__code__.co_filename)
                tree=ast.parse(''.join(all_lines))
                for node in ast.walk(tree):
                    if isinstance(node,ast.FunctionDef) and node.name==obj.__name__ and node.lineno>=obj.__code__.co_firstlineno:
                        return all_lines[node.lineno-1:node.end_lineno],node.lineno
            return lines,start
        source_lines._fla_compat=True
        inspect.getsourcelines=source_lines
    import torch
    from fla.modules.causal_conv1d import causal_conv1d
    from transformers.models.qwen3_5 import modeling_qwen3_5 as qwen
    def convolution(hidden_states,weight,bias=None,activation=None,**kwargs):
        output,_=causal_conv1d(hidden_states.transpose(1,2).contiguous(),weight=weight,bias=bias,activation=activation,backend='triton')
        return output.transpose(1,2).contiguous()
    def update(hidden_states,conv_state,weight,bias=None,activation=None):
        output,state=causal_conv1d(hidden_states.transpose(1,2).contiguous(),weight=weight,bias=bias,activation=activation,initial_state=conv_state,output_final_state=True,backend='triton')
        conv_state.copy_(state)
        return output.transpose(1,2).contiguous()
    qwen.causal_conv1d_fn=convolution
    qwen.causal_conv1d_update=update
    return {'convolution':'fla.modules.causal_conv1d / Triton','delta_rule':'fla.ops.gated_delta_rule','device':torch.cuda.get_device_name()}
